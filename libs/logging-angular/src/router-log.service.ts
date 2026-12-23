import { DestroyRef, inject, Injectable } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  ActivatedRouteSnapshot,
  Event,
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  Router,
} from "@angular/router";
import { concat, defer, EMPTY, filter, from, map, Observable, of, switchMap } from "rxjs";

import { LogLevel, LogService } from "@bitwarden/logging";

import { LOGGABLE_ROUTE_PARAMS, LoggableRouteParamsData } from "./loggable-route-params";

interface RouteLogLine {
  level: LogLevel;
  message: string;
}

/**
 * Cancellations worth recording. `Redirect` and `SupersededByNewNavigation` happen on
 * routine flows (root redirects, guards restoring the last page) and would only add noise.
 */
const LOGGED_CANCELLATIONS: ReadonlySet<NavigationCancellationCode> = new Set([
  NavigationCancellationCode.GuardRejected,
  NavigationCancellationCode.NoDataFromResolver,
  NavigationCancellationCode.Aborted,
]);

/**
 * Logs route changes so the Flight Recorder shows where the user was.
 *
 * Only route patterns are logged (e.g. `/send/:sendId/:key`), never the URL, its params,
 * query or fragment, because URLs can carry emails, tokens and keys. For the same reason
 * cancellation reasons and error messages, which Angular fills with the URL, are not logged.
 * A route can list param values that are safe to show, such as `/vault/trash`; see
 * {@link LoggableRouteParamsData}.
 *
 * Logs nothing unless the Flight Recorder records, since `LogService` also writes to the
 * console and, on desktop, to the log file.
 */
@Injectable({ providedIn: "root" })
export class RouterLogService {
  private readonly router = inject(Router);
  private readonly logService = inject(LogService);

  private readonly destroyRef = inject(DestroyRef);

  private lastPattern: string | undefined;
  /** The matched path, kept in memory to tell param changes apart. Never logged. */
  private lastPath: string | undefined;

  /**
   * Starts logging route changes. Each client calls this once from its `InitService`, before
   * the first navigation.
   */
  start(): void {
    // Remove the gate with PM30935_FlightRecorderTsLogging, see PM-44113.
    from(this.logService.recorderEnabled())
      .pipe(
        switchMap((enabled) => (enabled ? this.lines$() : EMPTY)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ level, message }) => this.logService.write(level, message));
  }

  private lines$(): Observable<RouteLogLine> {
    // The recorder is decided after the first navigation has usually finished, so start
    // with the route the user is already on.
    const current$ = defer(() => {
      if (!this.router.navigated) {
        return EMPTY;
      }

      const root = this.router.routerState.snapshot.root;
      const initialRoute = skipOnError(() => this.arrived(root));
      return of(initialRoute);
    });
    const events$ = this.router.events.pipe(
      map((event) => skipOnError(() => this.toLogLine(event))),
    );

    return concat(current$, events$).pipe(filter((line) => line != null));
  }

  private toLogLine(event: Event): RouteLogLine | undefined {
    if (event instanceof NavigationEnd) {
      return this.arrived(this.router.routerState.snapshot.root);
    }

    if (event instanceof NavigationCancel) {
      if (event.code == null || !LOGGED_CANCELLATIONS.has(event.code)) {
        return undefined;
      }
      return {
        level: LogLevel.Info,
        message: `[Router] Navigation cancelled: ${NavigationCancellationCode[event.code]}`,
      };
    }

    if (event instanceof NavigationError) {
      const pattern = event.target != null ? routePattern(event.target.root) : "unknown route";
      return {
        level: LogLevel.Warning,
        message: `[Router] Navigation failed (${errorName(event.error)}) to ${pattern}`,
      };
    }

    return undefined;
  }

  /** Skips navigations that stay on the same path, such as query or fragment changes. */
  private arrived(root: ActivatedRouteSnapshot): RouteLogLine | undefined {
    const pattern = routePattern(root);
    const path = matchedPath(root);
    if (path === this.lastPath) {
      return undefined;
    }

    const paramsChanged = pattern === this.lastPattern;
    this.lastPattern = pattern;
    this.lastPath = path;

    return {
      level: LogLevel.Info,
      message: `[Router] Navigated to ${pattern}${paramsChanged ? " (params changed)" : ""}`,
    };
  }
}

/**
 * Joins the primary outlet's route configs, e.g. `/organizations/:organizationId/vault`.
 *
 * Safe only while every route `path` is written in code. A path built from runtime data
 * would be logged as is, so route paths must never contain user data.
 */
function routePattern(root: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  for (let node = root.firstChild; node != null; node = node.firstChild) {
    const path = node.routeConfig?.path;
    if (path) {
      parts.push(withLoggableParams(path, node));
    }
  }
  return `/${parts.join("/")}`;
}

/**
 * Swaps each `:param` in `path` for its value when the route lists that value as loggable (see
 * {@link LoggableRouteParamsData}). Every other param keeps its `:param` name.
 */
function withLoggableParams(path: string, node: ActivatedRouteSnapshot): string {
  const loggable: LoggableRouteParamsData[typeof LOGGABLE_ROUTE_PARAMS] | undefined =
    node.routeConfig?.data?.[LOGGABLE_ROUTE_PARAMS];
  if (loggable == null) {
    return path;
  }

  return path
    .split("/")
    .map((segment) => {
      if (!segment.startsWith(":")) {
        return segment;
      }
      const name = segment.slice(1);
      const value = node.params[name];
      const allowed = loggable[name];
      return Array.isArray(allowed) && allowed.includes(value) ? value : segment;
    })
    .join("/");
}

/** Joins the primary outlet's matched URL segments, without query, fragment or matrix params. */
function matchedPath(root: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  for (let node = root.firstChild; node != null; node = node.firstChild) {
    parts.push(...node.url.map((segment) => segment.path));
  }
  return `/${parts.join("/")}`;
}

/**
 * Runs `build`, dropping the line if it throws, so one unexpected event can't end route
 * logging for the rest of the session.
 */
function skipOnError(build: () => RouteLogLine | undefined): RouteLogLine | undefined {
  try {
    return build();
  } catch {
    return undefined;
  }
}

/**
 * Names the error without its message, which can contain the URL. Angular errors carry a
 * numeric code, formatted the way Angular does (`NG04002`). Other errors can also carry a
 * numeric code (e.g. `DOMException`), so the code is used only when Angular put it at the
 * start of the message.
 */
function errorName(error: unknown): string {
  if (!(error instanceof Error)) {
    return "Error";
  }
  if ("code" in error && typeof error.code === "number") {
    const ngCode = `NG0${Math.abs(error.code)}`;
    if (error.message.startsWith(ngCode)) {
      return ngCode;
    }
  }
  return typeof error.name === "string" && /^[A-Za-z]{1,64}$/.test(error.name)
    ? error.name
    : "Error";
}
