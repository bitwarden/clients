import { Subject } from "rxjs";

import { RecentRemovalEvicted, RecentRemovals } from "../recent-removals";

import { TabEvent, TabSignalKind } from "./enums";
import type { ObservedWindow, TabLifecycleEvent, TabSignal } from "./types";

/**
 * What the reducer holds: each window's active tab, and the focused window. Every tab event other
 * than login and logout is a difference between these facts before and after a signal. A window
 * with no active tab is known but empty.
 */
type Facts = Readonly<{
  windows: ReadonlyMap<number, number | undefined>;
  focusedWindow: number | undefined;
}>;

const WINDOW_ID_NONE = -1;

/** Each window's active tab, mapped to whether its window is focused. */
function activeTabs(facts: Facts): Map<number, boolean> {
  const active = new Map<number, boolean>();
  for (const [windowId, tabId] of facts.windows) {
    if (tabId !== undefined) {
      active.set(tabId, windowId === facts.focusedWindow);
    }
  }
  return active;
}

function factsFrom(windows: readonly ObservedWindow[]): Facts {
  const active = new Map<number, number | undefined>();
  let focusedWindow: number | undefined;
  for (const window of windows) {
    if (window.id === undefined) {
      continue;
    }
    active.set(window.id, window.tabs?.find((tab) => tab.active)?.id);
    if (window.focused) {
      focusedWindow = window.id;
    }
  }
  return { windows: active, focusedWindow };
}

/**
 * The tab events that take `before` to `after`: deactivate and blur, then activate and focus. A tab
 * that becomes active carries its focus in its activation, so it gets no separate focus.
 */
function diff(
  before: Facts,
  after: Facts,
  signedIn: boolean,
): Extract<TabSignal, { kind: typeof TabSignalKind.Tab }>[] {
  const was = activeTabs(before);
  const is = activeTabs(after);
  const signal = (tabId: number, event: TabLifecycleEvent) =>
    ({ kind: TabSignalKind.Tab, tabId, event, signedIn }) as const;

  const signals = [];
  for (const [tabId, focused] of was) {
    if (!is.has(tabId)) {
      signals.push(signal(tabId, { kind: TabEvent.Deactivate }));
    } else if (focused && !is.get(tabId)) {
      signals.push(signal(tabId, { kind: TabEvent.Blur }));
    }
  }
  for (const [tabId, focused] of is) {
    if (!was.has(tabId)) {
      signals.push(signal(tabId, { kind: TabEvent.Activate, focused }));
    } else if (focused && !was.get(tabId)) {
      signals.push(signal(tabId, { kind: TabEvent.Focus }));
    }
  }
  return signals;
}

/**
 * Reduces the browser's tab, window and account signals to the events the tab-lifecycle machine
 * takes, as `lifecycle/design.md` defines them under "Event transitions", including the rules of
 * delivery.
 *
 * Every method takes one signal and reports what follows from it on {@link signals$}. A method
 * that returns `false` could not interpret its signal, or all of it, against what the reducer
 * holds, and has reported nothing for what it could not interpret: the caller reads the browser's
 * windows and passes them to {@link TabSignalReducer.reconciled}. If the windows cannot be read, the
 * facts stand.
 */
export class TabSignalReducer implements Disposable {
  private facts: Facts = { windows: new Map(), focusedWindow: undefined };
  private signedIn: boolean | undefined;
  /**
   * Tabs injected before the first account observation. They are reported after the next
   * reconciliation, for the tabs the browser still holds: a removal before the accounts are observed
   * is not heard.
   */
  private readonly injectedBeforeAccounts = new Set<number>();
  /** The tabs most recently removed, so a late injection into one makes nothing of it. */
  private readonly removedTabs: RecentRemovals;
  private readonly reported = new Subject<TabSignal>();

  /**
   * @param onRecentRemovalEvicted - Called when the reducer forgets a removed tab while a late
   * signal for it could still arrive.
   */
  constructor(onRecentRemovalEvicted: RecentRemovalEvicted) {
    this.removedTabs = new RecentRemovals(onRecentRemovalEvicted);
  }

  /** What follows from each signal, in the order it is to be applied. */
  readonly signals$ = this.reported.asObservable();

  /**
   * The accounts' state. The first observation sets what every tab event is stamped with, and
   * delivers neither `login` nor `logout`. Each crossing after it delivers one of them to every
   * tab.
   */
  accountChanged(signedIn: boolean): boolean {
    if (signedIn === this.signedIn) {
      return true;
    }
    const initial = this.signedIn === undefined;
    this.signedIn = signedIn;
    if (initial) {
      return true;
    }

    this.reported.next({
      kind: TabSignalKind.All,
      event: { kind: signedIn ? TabEvent.Login : TabEvent.Logout },
      signedIn,
    });
    if (signedIn) {
      // Signing in says nothing about which tab the user is looking at, so every window's active
      // tab is announced again for the machine to promote.
      for (const [tabId, focused] of activeTabs(this.facts)) {
        this.reported.next({
          kind: TabSignalKind.Tab,
          tabId,
          event: { kind: TabEvent.Activate, focused },
          signedIn,
        });
      }
    }
    return true;
  }

  /**
   * Starts the seed: every window's active tab is announced once the browser's windows are
   * {@link TabSignalReducer.reconciled}. It says that the browser must be asked.
   */
  seed(): boolean {
    return false;
  }

  /** Takes the browser's windows as the facts, and reports what differs from the facts held. */
  reconciled(windows: readonly ObservedWindow[]): void {
    this.apply(factsFrom(windows));
    this.reportInjectedBeforeAccounts(windows);
  }

  tabActivated(tabId: number, windowId: number): boolean {
    // A window the reducer has not heard of might hold tabs it has not heard of either.
    if (!this.facts.windows.has(windowId)) {
      return false;
    }
    this.activate(windowId, tabId);
    return true;
  }

  /** A tab without an id cannot be tracked, so it is not reported. */
  tabCreated(tab: Readonly<{ id?: number; windowId: number; active: boolean }>): boolean {
    // A tab created active need not be followed by an activation, and the window it was created
    // in may be new. The tab's own window and activity are all there is to learn.
    if (tab.active && tab.id !== undefined) {
      this.activate(tab.windowId, tab.id);
    }
    return true;
  }

  /**
   * A frame of the tab had the autofill scripts injected, so the tab holds a page autofill may act
   * on, whether or not it is active. The tab is made known to the lifecycles. An injection before
   * the first account observation is held until the reconciliation after it, so the tab is stamped
   * correctly and is reported only if the browser still holds it. An injection into a recently
   * removed tab is ignored.
   */
  frameInjected(tabId: number): boolean {
    if (this.removedTabs.has(tabId)) {
      return true;
    }
    if (this.signedIn === undefined) {
      this.injectedBeforeAccounts.add(tabId);
      return true;
    }
    this.reported.next({ kind: TabSignalKind.Injected, tabId, signedIn: this.signedIn });
    return true;
  }

  /**
   * The browser reports a replaced tab as replaced, not removed. The replaced tab is gone, and the
   * browser does not say whether its replacement is its window's active tab.
   */
  tabReplaced(removedTabId: number): boolean {
    this.tabRemoved(removedTabId);
    return false;
  }

  /** The browser does not say whether a tab landed as its window's active tab. */
  tabAttached(): boolean {
    return false;
  }

  tabDetached(tabId: number, oldWindowId: number): boolean {
    // A tab detached from a window it was not active in changes nothing the reducer holds.
    if (this.facts.windows.get(oldWindowId) === tabId) {
      this.apply({ ...this.facts, windows: this.withWindow(oldWindowId, undefined) });
    }
    return true;
  }

  tabRemoved(tabId: number): boolean {
    this.removedTabs.add(tabId);
    this.injectedBeforeAccounts.delete(tabId);
    // The tab is not its window's active tab, and it is not deactivated: its removal ends its
    // machine. Its window waits for the tab the browser activates in its place.
    const windows = new Map(this.facts.windows);
    for (const [windowId, activeTabId] of windows) {
      if (activeTabId === tabId) {
        windows.set(windowId, undefined);
      }
    }
    this.facts = { ...this.facts, windows };
    this.reported.next({ kind: TabSignalKind.Removed, tabId });
    return true;
  }

  windowFocusChanged(windowId: number): boolean {
    if (windowId === WINDOW_ID_NONE || !this.facts.windows.has(windowId)) {
      return false;
    }
    this.apply({ ...this.facts, focusedWindow: windowId });
    return true;
  }

  windowRemoved(windowId: number): boolean {
    const windows = new Map(this.facts.windows);
    windows.delete(windowId);
    // Its tabs are reported removed, and the browser reports the focus it moves to.
    this.apply({
      windows,
      focusedWindow: this.facts.focusedWindow === windowId ? undefined : this.facts.focusedWindow,
    });
    return true;
  }

  /** Reports the held injections of the tabs among `windows`, and forgets every held injection. */
  private reportInjectedBeforeAccounts(windows: readonly ObservedWindow[]): void {
    if (this.signedIn === undefined || this.injectedBeforeAccounts.size === 0) {
      return;
    }
    const held = new Set(windows.flatMap((window) => window.tabs ?? []).map((tab) => tab.id));
    for (const tabId of this.injectedBeforeAccounts) {
      if (held.has(tabId)) {
        this.reported.next({ kind: TabSignalKind.Injected, tabId, signedIn: this.signedIn });
      }
    }
    this.injectedBeforeAccounts.clear();
  }

  [Symbol.dispose](): void {
    this.reported.complete();
  }

  private activate(windowId: number, tabId: number): void {
    this.apply({ ...this.facts, windows: this.withWindow(windowId, tabId) });
  }

  private withWindow(windowId: number, tabId: number | undefined) {
    return new Map(this.facts.windows).set(windowId, tabId);
  }

  private apply(next: Facts): void {
    // Tab events are derived only after the first account observation, which sets `signedIn`.
    // The facts are committed before anything is reported, so what hears of a signal reads them
    // as they are after it.
    const signals = diff(this.facts, next, this.signedIn ?? false);
    this.facts = next;
    for (const signal of signals) {
      this.reported.next(signal);
    }
  }
}
