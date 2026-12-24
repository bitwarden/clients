// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Location } from "@angular/common";
import { Injectable, inject } from "@angular/core";
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Data,
  NavigationEnd,
  Router,
  UrlSerializer,
  UrlTree,
} from "@angular/router";
import { filter, first, firstValueFrom, map, Observable, of, switchMap, tap } from "rxjs";

import { GlobalStateProvider, StateProvider } from "@bitwarden/common/platform/state";

import {
  POPUP_ROUTE_HISTORY_KEY,
  RouteHistoryCacheState,
} from "../../../platform/services/popup-view-cache-background.service";
import BrowserPopupUtils from "../../browser/browser-popup-utils";

/** Query param set by the browser file picker popout, see `BrowserFilePickerPopout` */
const SSH_KEY_MODE_PARAM = "sshKeyMode";

/**
 * Preserves route history when opening and closing the popup
 *
 * Routes marked with `doNotSaveUrl` will not be stored
 **/
@Injectable({
  providedIn: "root",
})
export class PopupRouterCacheService {
  private router = inject(Router);
  private state = inject(GlobalStateProvider).get(POPUP_ROUTE_HISTORY_KEY);
  private location = inject(Location);

  private hasNavigated = false;

  private _hasRestoredCache = false;
  get hasRestoredCache() {
    return this._hasRestoredCache;
  }

  constructor() {
    // The import popout opens at its own URL, whose `sshKeyMode` query param selects import mode.
    const importPopoutUrl = this.getImportPopoutUrl();

    // init history with existing state. The import popout's own URL goes last, so its query
    // param survives the replay while the earlier entries keep `back()` working.
    this.history$()
      .pipe(first())
      .subscribe((history) => {
        if (!Array.isArray(history)) {
          return;
        }
        history.forEach(({ url }) => this.location.go(url));
        if (importPopoutUrl != null) {
          this.location.go(importPopoutUrl);
        }
      });

    // update state when route change occurs
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        tap(() => {
          // `Location.back()` can now be called successfully
          this.hasNavigated = true;
        }),
        map((event) => {
          const state: ActivatedRouteSnapshot = this.router.routerState.snapshot.root;

          let child = state.firstChild;
          while (child.firstChild) {
            child = child.firstChild;
          }
          return { event, data: child.data };
        }),
        filter(({ data }) => {
          return !data?.doNotSaveUrl;
        }),
        switchMap(({ event, data }) => this.push(event.url, data)),
      )
      .subscribe();
  }

  /** The URL a popout was opened with when it asks for SSH key import mode, otherwise `null` */
  private getImportPopoutUrl(): string | null {
    if (!BrowserPopupUtils.inPopout(window)) {
      return null;
    }
    const url = this.location.path(true);
    const queryStart = url.indexOf("?");
    const params = new URLSearchParams(queryStart === -1 ? "" : url.substring(queryStart + 1));
    return params.get(SSH_KEY_MODE_PARAM) === "import" ? url : null;
  }

  history$(): Observable<RouteHistoryCacheState[]> {
    return this.state.state$;
  }

  async setHistory(state: RouteHistoryCacheState[]): Promise<RouteHistoryCacheState[]> {
    return this.state.update(() => state);
  }

  async keepHistoryOnTabChange(): Promise<RouteHistoryCacheState[] | null> {
    const history = await firstValueFrom(this.history$());
    const lastRoute = history?.at(-1);
    if (!lastRoute?.options?.resetRouterCacheOnTabChange) {
      return null;
    }
    await this.setHistory([
      ...history.slice(0, -1),
      { ...lastRoute, options: { ...lastRoute.options, resetRouterCacheOnTabChange: false } },
    ]);
    return history;
  }

  /** Get the last item from the history stack, or `null` if empty */
  last$(): Observable<RouteHistoryCacheState | null> {
    return this.history$().pipe(
      map((history) => {
        if (!history || history.length === 0) {
          return null;
        }
        return history[history.length - 1];
      }),
    );
  }

  /**
   * If in browser popup, push new route onto history stack
   */
  private async push(url: string, data: Data) {
    if (
      !BrowserPopupUtils.inPopup(window) ||
      url === (await firstValueFrom(this.last$().pipe(map((h) => h?.url))))
    ) {
      return;
    }

    const routeEntry: RouteHistoryCacheState = {
      url,
      options: {
        resetRouterCacheOnTabChange: data?.resetRouterCacheOnTabChange ?? false,
      },
    };

    await this.state.update((prevState) =>
      prevState == null ? [routeEntry] : prevState.concat(routeEntry),
    );
  }

  /**
   * Navigate back in history
   */
  async back(updateCache = false) {
    if (!updateCache && !BrowserPopupUtils.inPopup(window)) {
      this.location.back();
      return;
    }

    const history = await this.state.update((prevState) =>
      prevState ? prevState.slice(0, -1) : [],
    );

    if (this.hasNavigated && history.length) {
      this.location.back();
      return;
    }

    // if no history is present, fallback to vault page
    await this.router.navigate([""]);
  }

  /**
   * Mark the cache as restored to prevent the router `popupRouterCacheGuard` from
   * redirecting to the last visited route again this session.
   */
  markCacheRestored() {
    this._hasRestoredCache = true;
  }
}

/**
 * Forgets the popup's route history, so it next opens on its default page. Unlike
 * {@link PopupRouterCacheService}, whose constructor replays the history into `Location`, this is
 * safe to call from a page that is not the popup, such as an extension tab.
 **/
export async function resetPopupRouteHistory(stateProvider: StateProvider): Promise<void> {
  await stateProvider.getGlobal(POPUP_ROUTE_HISTORY_KEY).update(() => []);
}

/**
 * Redirect to the last visited route. Should be applied to root route.
 **/
export const popupRouterCacheGuard = ((): Observable<true | UrlTree> => {
  const popupHistoryService = inject(PopupRouterCacheService);
  const urlSerializer = inject(UrlSerializer);

  if (popupHistoryService.hasRestoredCache) {
    return of(true);
  }

  return popupHistoryService.last$().pipe(
    map((entry) => {
      if (!entry) {
        return true;
      }

      popupHistoryService.markCacheRestored();
      return urlSerializer.parse(entry.url);
    }),
  );
}) satisfies CanActivateFn;
