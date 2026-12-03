import {
  defer,
  distinctUntilChanged,
  fromEvent,
  interval,
  map,
  merge,
  Observable,
  startWith,
} from "rxjs";

export const ONLINE_POLL_MS = 2_000;

/**
 * Whether the browser reports a network connection, in the worker or the popup. `false` is
 * reliable; `true` only means a network exists, so a failed server call still counts as offline.
 */
export function online$(): Observable<boolean> {
  return defer(() =>
    merge(
      fromEvent(globalThis, "online"),
      fromEvent(globalThis, "offline"),
      // Chromium fires neither event in a service worker, but `navigator.onLine` stays current.
      interval(ONLINE_POLL_MS),
    ).pipe(
      map(() => globalThis.navigator.onLine),
      startWith(globalThis.navigator.onLine),
      distinctUntilChanged(),
    ),
  );
}
