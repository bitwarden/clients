import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import {
  GuardsCheckStart,
  provideRouter,
  Router,
  RouterFeatures,
  RouterOutlet,
  Routes,
  withHashLocation,
  withRouterConfig,
} from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { EMPTY, filter, firstValueFrom } from "rxjs";

import { LogLevel, LogService } from "@bitwarden/logging";

import { LOGGABLE_ROUTE_PARAMS, LoggableRouteParamsData } from "./loggable-route-params";
import { RouterLogService } from "./router-log.service";

@Component({
  selector: "test-page",
  template: "page",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class PageComponent {}

@Component({
  selector: "test-layout",
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet /><router-outlet name="secondary" /><router-outlet
      name="environment-selector"
    />`,
})
class LayoutComponent {}

const SEND_KEY = "send-key-value";
const EMAIL = "user@example.com";
const SEARCH = "search-text";
const ORG_A = "org-a-id";
const ORG_B = "org-b-id";

class ChunkLoadError extends Error {
  override name = "ChunkLoadError";
}

let releaseGuard: ((allow: boolean) => void) | undefined;

const routes: Routes = [
  { path: "popup", outlet: "aux", component: PageComponent },
  { path: "vault", component: PageComponent },
  { path: "settings", component: PageComponent },
  // Like the vault scope route: named vaults may be logged, organization ids may not.
  {
    path: "vault/:vaultId",
    data: {
      [LOGGABLE_ROUTE_PARAMS]: { vaultId: ["my-vault", "trash", "archive"] },
    } satisfies LoggableRouteParamsData,
    component: PageComponent,
  },
  {
    path: "scoped/:vaultId/:itemId",
    data: { [LOGGABLE_ROUTE_PARAMS]: { vaultId: ["trash"] } } satisfies LoggableRouteParamsData,
    component: PageComponent,
  },
  {
    path: "organizations/:organizationId",
    children: [{ path: "vault", component: PageComponent }],
  },
  {
    path: "held",
    canActivate: [() => new Promise<boolean>((resolve) => (releaseGuard = resolve))],
    component: PageComponent,
  },
  // Same shape as the web anon layout: a primary page plus named outlets.
  {
    path: "",
    component: LayoutComponent,
    children: [
      {
        path: "login",
        children: [
          { path: "", component: PageComponent },
          { path: "", outlet: "secondary", component: PageComponent },
          { path: "", outlet: "environment-selector", component: PageComponent },
        ],
      },
      {
        path: "send/:sendId/:key",
        children: [
          { path: "", component: PageComponent },
          { path: "", outlet: "secondary", component: PageComponent },
        ],
      },
    ],
  },
  { path: "blocked", canActivate: [() => false], component: PageComponent },
  {
    path: "redirecting",
    canActivate: [() => inject(Router).parseUrl(`/login?email=${EMAIL}`)],
    component: PageComponent,
  },
  {
    path: "guard-throws",
    canActivate: [
      () => {
        throw new Error(`failed at /guard-throws?email=${EMAIL}`);
      },
    ],
    component: PageComponent,
  },
  {
    path: "chunk-fails",
    canActivate: [
      () => {
        throw new ChunkLoadError(`Loading chunk for /chunk-fails?email=${EMAIL} failed`);
      },
    ],
    component: PageComponent,
  },
  {
    path: "resolver-throws/:id",
    resolve: {
      data: () => {
        throw new Error(`no data for ${ORG_A}`);
      },
    },
    component: PageComponent,
  },
  {
    // API failures reject with ErrorResponse, which is not an Error.
    path: "throws-response",
    canActivate: [
      () => {
        throw { statusCode: 400, message: `no account for ${EMAIL}` };
      },
    ],
    component: PageComponent,
  },
  {
    path: "throws-unsafe-name",
    canActivate: [
      () => {
        throw Object.assign(new Error("failed"), { name: `Error at /x?email=${EMAIL}` });
      },
    ],
    component: PageComponent,
  },
  {
    // Shaped like a DOMException: an Error with a numeric legacy code.
    path: "throws-abort",
    canActivate: [
      () => {
        throw Object.assign(new Error(`aborted fetching /x?email=${EMAIL}`), {
          name: "AbortError",
          code: 20,
        });
      },
    ],
    component: PageComponent,
  },
  {
    path: "throws-symbol-name",
    canActivate: [
      () => {
        throw Object.assign(new Error("failed"), { name: Symbol("odd") });
      },
    ],
    component: PageComponent,
  },
  {
    // A numeric code with a non-text message makes describing the error itself throw.
    path: "throws-malformed",
    canActivate: [
      () => {
        throw Object.assign(new Error(), { code: 5, message: 42 });
      },
    ],
    component: PageComponent,
  },
  {
    path: "no-data",
    resolve: { data: () => EMPTY },
    component: PageComponent,
  },
  { path: "**", component: PageComponent },
];

/** Lets promise and router work queued so far settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("RouterLogService", () => {
  let logService: MockProxy<LogService>;
  let decide: (enabled: boolean) => void;
  let router: Router;
  let harness: RouterTestingHarness;

  /**
   * Every write as "<level> <message>". Fails on any extra argument, since one could carry the
   * raw navigation event or URL past the message-only checks.
   */
  const lines = () =>
    logService.write.mock.calls.map((args) => {
      expect(args).toHaveLength(2);
      const [level, message] = args;
      return `${LogLevel[level]} ${message}`;
    });

  async function setup(options: { routes?: Routes; features?: RouterFeatures[] } = {}) {
    logService = mock<LogService>();
    logService.recorderEnabled.mockReturnValue(
      new Promise<boolean>((resolve) => {
        decide = resolve;
      }),
    );

    TestBed.configureTestingModule({
      providers: [
        provideRouter(options.routes ?? routes, ...(options.features ?? [])),
        { provide: LogService, useValue: logService },
      ],
    });

    router = TestBed.inject(Router);
    // Started explicitly, as each client's InitService does.
    TestBed.inject(RouterLogService).start();
    harness = await RouterTestingHarness.create();
  }

  /** Enables recording and lets the service pick that up. */
  async function enable() {
    decide(true);
    await settle();
  }

  /** Navigates, swallowing the rejection a failed navigation produces. */
  async function navigate(url: string) {
    try {
      await router.navigateByUrl(url);
    } catch {
      // Expected for failing navigations.
    }
  }

  /** Mirrors the debounced search in the web vault. */
  function search(text: string | null) {
    return router.navigate([], {
      queryParams: { search: text },
      queryParamsHandling: "merge",
      replaceUrl: true,
    });
  }

  function expectNothingSensitive() {
    const all = JSON.stringify(logService.write.mock.calls);
    for (const value of [SEND_KEY, EMAIL, SEARCH, ORG_A, ORG_B, "?", "#", ";"]) {
      expect(all).not.toContain(value);
    }
  }

  describe("gating on the recorder", () => {
    it("logs nothing when the recorder is disabled", async () => {
      await setup();
      decide(false);
      await harness.navigateByUrl("/vault");
      await navigate("/blocked");
      await navigate("/guard-throws");

      expect(logService.write).not.toHaveBeenCalled();
    });

    it("logs nothing while the recorder is undecided", async () => {
      await setup();
      await harness.navigateByUrl("/vault");

      expect(logService.write).not.toHaveBeenCalled();
    });

    it("logs the current route when enabled after the first navigation", async () => {
      await setup();
      await harness.navigateByUrl("/vault");

      await enable();
      await harness.navigateByUrl("/settings");

      expect(lines()).toEqual([
        "Info [Router] Navigated to /vault",
        "Info [Router] Navigated to /settings",
      ]);
    });

    it("logs the first navigation once when enabled before it", async () => {
      await setup();
      await enable();

      await harness.navigateByUrl("/vault");

      expect(lines()).toEqual(["Info [Router] Navigated to /vault"]);
    });

    it("logs the first navigation once when enabled while it is in progress", async () => {
      await setup();
      const guardsChecking = firstValueFrom(
        router.events.pipe(filter((event) => event instanceof GuardsCheckStart)),
      );
      const navigation = router.navigateByUrl("/held");
      await guardsChecking;

      await enable();
      releaseGuard?.(true);
      await navigation;

      expect(lines()).toEqual(["Info [Router] Navigated to /held"]);
    });

    it("logs the current route, then the next one, when enabled during a later navigation", async () => {
      await setup();
      await harness.navigateByUrl("/vault");
      const guardsChecking = firstValueFrom(
        router.events.pipe(filter((event) => event instanceof GuardsCheckStart)),
      );
      const navigation = router.navigateByUrl("/held");
      await guardsChecking;

      await enable();
      releaseGuard?.(true);
      await navigation;

      expect(lines()).toEqual([
        "Info [Router] Navigated to /vault",
        "Info [Router] Navigated to /held",
      ]);
    });

    it("logs at info level", async () => {
      await setup();
      await enable();

      await harness.navigateByUrl("/vault");

      expect(logService.write).toHaveBeenCalledWith(LogLevel.Info, "[Router] Navigated to /vault");
    });
  });

  describe("skipping repeats", () => {
    beforeEach(async () => {
      await setup();
      await enable();
    });

    it("logs a search that only changes the query once", async () => {
      await harness.navigateByUrl("/vault");
      for (const text of ["s", "se", "sea", SEARCH, null]) {
        await search(text);
      }

      expect(lines()).toEqual(["Info [Router] Navigated to /vault"]);
      expectNothingSensitive();
    });

    it("skips fragment and matrix param changes", async () => {
      await harness.navigateByUrl("/vault");
      await navigate("/vault#fragment");
      await navigate("/vault;id=matrix-value");

      expect(lines()).toEqual(["Info [Router] Navigated to /vault"]);
    });

    it("logs returning to a page after leaving it", async () => {
      await harness.navigateByUrl("/vault");
      await harness.navigateByUrl("/settings");
      await harness.navigateByUrl("/vault");

      expect(lines()).toEqual([
        "Info [Router] Navigated to /vault",
        "Info [Router] Navigated to /settings",
        "Info [Router] Navigated to /vault",
      ]);
    });

    it("notes a param change without the values", async () => {
      await harness.navigateByUrl(`/organizations/${ORG_A}/vault`);
      await search(SEARCH);
      await harness.navigateByUrl(`/organizations/${ORG_B}/vault`);

      expect(lines()).toEqual([
        "Info [Router] Navigated to /organizations/:organizationId/vault",
        "Info [Router] Navigated to /organizations/:organizationId/vault (params changed)",
      ]);
      expectNothingSensitive();
    });
  });

  it("skips same-URL reloads", async () => {
    await setup({ features: [withRouterConfig({ onSameUrlNavigation: "reload" })] });
    await enable();

    await harness.navigateByUrl("/vault");
    await navigate("/vault");
    await navigate("/vault");

    expect(lines()).toEqual(["Info [Router] Navigated to /vault"]);
  });

  describe("route patterns", () => {
    beforeEach(async () => {
      await setup();
      await enable();
    });

    it("follows the primary outlet past named outlets", async () => {
      await harness.navigateByUrl("/login");

      expect(lines()).toEqual(["Info [Router] Navigated to /login"]);
    });

    it("follows the primary outlet when an auxiliary outlet is in the URL", async () => {
      await harness.navigateByUrl("/(aux:popup//vault)");

      expect(lines()).toEqual(["Info [Router] Navigated to /vault"]);
    });

    it("logs the pattern instead of path params", async () => {
      await harness.navigateByUrl(`/send/send-id/${SEND_KEY}`);

      expect(lines()).toEqual(["Info [Router] Navigated to /send/:sendId/:key"]);
      expectNothingSensitive();
    });

    it("shows a param value the route lists as loggable", async () => {
      await harness.navigateByUrl("/vault/trash");

      expect(lines()).toEqual(["Info [Router] Navigated to /vault/trash"]);
    });

    it("hides a param value the route doesn't list", async () => {
      await harness.navigateByUrl(`/vault/${ORG_A}`);

      expect(lines()).toEqual(["Info [Router] Navigated to /vault/:vaultId"]);
      expectNothingSensitive();
    });

    it("logs switching between loggable values as separate pages", async () => {
      await harness.navigateByUrl("/vault/my-vault");
      await harness.navigateByUrl("/vault/trash");
      await harness.navigateByUrl(`/vault/${ORG_A}`);
      await harness.navigateByUrl(`/vault/${ORG_B}`);

      expect(lines()).toEqual([
        "Info [Router] Navigated to /vault/my-vault",
        "Info [Router] Navigated to /vault/trash",
        "Info [Router] Navigated to /vault/:vaultId",
        "Info [Router] Navigated to /vault/:vaultId (params changed)",
      ]);
      expectNothingSensitive();
    });

    it("shows only the listed param, keeping the route's other params hidden", async () => {
      await harness.navigateByUrl(`/scoped/trash/${SEND_KEY}`);

      expect(lines()).toEqual(["Info [Router] Navigated to /scoped/trash/:itemId"]);
      expectNothingSensitive();
    });

    it("logs the wildcard pattern for unknown routes", async () => {
      await harness.navigateByUrl(`/unknown/${SEND_KEY}`);

      expect(lines()).toEqual(["Info [Router] Navigated to /**"]);
      expectNothingSensitive();
    });
  });

  it("logs the same pattern with hash location", async () => {
    await setup({ features: [withHashLocation()] });
    await enable();

    await harness.navigateByUrl(`/send/send-id/${SEND_KEY}`);

    expect(lines()).toEqual(["Info [Router] Navigated to /send/:sendId/:key"]);
  });

  describe("cancelled navigations", () => {
    beforeEach(async () => {
      await setup();
      await enable();
    });

    it("logs a guard rejection by its code", async () => {
      await harness.navigateByUrl("/vault");

      await navigate("/blocked");

      expect(lines()).toEqual([
        "Info [Router] Navigated to /vault",
        "Info [Router] Navigation cancelled: GuardRejected",
      ]);
    });

    it("logs only where a redirect lands", async () => {
      await navigate("/redirecting");

      expect(lines()).toEqual(["Info [Router] Navigated to /login"]);
      expectNothingSensitive();
    });

    it("skips navigations superseded by a newer one", async () => {
      await Promise.all([navigate("/vault"), navigate("/settings")]);

      expect(lines()).toEqual(["Info [Router] Navigated to /settings"]);
    });

    it("logs a resolver that returns no data by its code", async () => {
      await harness.navigateByUrl("/vault");

      await navigate("/no-data");

      expect(lines()).toEqual([
        "Info [Router] Navigated to /vault",
        "Info [Router] Navigation cancelled: NoDataFromResolver",
      ]);
    });

    it("logs an aborted navigation by its code", async () => {
      await harness.navigateByUrl("/vault");
      const guardsChecking = firstValueFrom(
        router.events.pipe(filter((event) => event instanceof GuardsCheckStart)),
      );
      const navigation = navigate("/held");
      await guardsChecking;

      router.currentNavigation()?.abort();
      releaseGuard?.(true);
      await navigation;

      expect(lines()).toEqual([
        "Info [Router] Navigated to /vault",
        "Info [Router] Navigation cancelled: Aborted",
      ]);
    });
  });

  describe("failed navigations", () => {
    beforeEach(async () => {
      await setup();
      await enable();
    });

    it("logs a warning with the error name and pattern, without the message", async () => {
      await navigate("/guard-throws");

      expect(logService.write.mock.calls).toEqual([
        [LogLevel.Warning, "[Router] Navigation failed (Error) to /guard-throws"],
      ]);
      expectNothingSensitive();
    });

    it("labels a thrown value that is not an Error as Error", async () => {
      await navigate("/throws-response");

      expect(lines()).toEqual(["Warning [Router] Navigation failed (Error) to /throws-response"]);
      expectNothingSensitive();
    });

    it("labels an error whose name is not a plain word as Error", async () => {
      await navigate("/throws-unsafe-name");

      expect(lines()).toEqual([
        "Warning [Router] Navigation failed (Error) to /throws-unsafe-name",
      ]);
      expectNothingSensitive();
    });

    it("keeps the name of a non-Angular error that has a numeric code", async () => {
      await navigate("/throws-abort");

      expect(lines()).toEqual(["Warning [Router] Navigation failed (AbortError) to /throws-abort"]);
      expectNothingSensitive();
    });

    it("labels an error whose name is not text as Error", async () => {
      await navigate("/throws-symbol-name");

      expect(lines()).toEqual([
        "Warning [Router] Navigation failed (Error) to /throws-symbol-name",
      ]);
    });

    it("keeps logging after an event it can't describe", async () => {
      await navigate("/throws-malformed");
      await harness.navigateByUrl("/vault");

      expect(lines()).toEqual(["Info [Router] Navigated to /vault"]);
    });

    it("keeps descriptive error names", async () => {
      await navigate("/chunk-fails");

      expect(lines()).toEqual([
        "Warning [Router] Navigation failed (ChunkLoadError) to /chunk-fails",
      ]);
      expectNothingSensitive();
    });

    it("logs the pattern of a route whose resolver fails", async () => {
      await navigate(`/resolver-throws/${ORG_A}`);

      expect(lines()).toEqual([
        "Warning [Router] Navigation failed (Error) to /resolver-throws/:id",
      ]);
      expectNothingSensitive();
    });
  });

  it("logs the Angular error code for an unmatched route, without the URL", async () => {
    await setup({ routes: [{ path: "vault", component: PageComponent }] });
    await enable();

    await navigate(`/unknown/${SEND_KEY}`);

    expect(lines()).toEqual(["Warning [Router] Navigation failed (NG04002) to unknown route"]);
    expectNothingSensitive();
  });
});
