import type { Observable } from "rxjs";

import type { TabEdgeCause, TabState } from "../enums";
import type { RecentRemovalEvicted } from "../recent-removals";

import type { TabEvent, TabSignalKind } from "./enums";

/**
 * An external input to the machine. `activate` carries the window's focus at the moment of
 * activation; `focus` and `blur` update it thereafter.
 */
export type TabLifecycleEvent =
  | { kind: typeof TabEvent.Login }
  | { kind: typeof TabEvent.Logout }
  | { kind: typeof TabEvent.Activate; focused: boolean }
  | { kind: typeof TabEvent.Deactivate }
  | { kind: typeof TabEvent.Focus }
  | { kind: typeof TabEvent.Blur }
  | { kind: typeof TabEvent.Command }
  | { kind: typeof TabEvent.Interact };

/** A tab's position in the machine: its state, the window focus behind it, and how it got there. */
export interface MachineContext {
  state: TabState;
  focused: boolean;
  cause: TabEdgeCause;
}

/** The window and its tabs, as the browser reports them. `chrome.windows.Window` satisfies it. */
export type ObservedWindow = Readonly<{
  id?: number;
  focused: boolean;
  /** Present when the browser is asked to populate the window; a window without them has no active tab. */
  tabs?: ReadonlyArray<Readonly<{ id?: number; active: boolean }>>;
}>;

/** What {@link feedTabSignalReducer} reads. Every stream is subscribed once. */
export type ReducerSources = Readonly<{
  /** Whether anyone is signed in. See {@link signedIn}. */
  signedIn$: Observable<boolean>;
  tabActivated$: Observable<Readonly<{ tabId: number; windowId: number }>>;
  tabCreated$: Observable<Readonly<{ id?: number; windowId: number; active: boolean }>>;
  tabRemoved$: Observable<Readonly<{ tabId: number }>>;
  tabReplaced$: Observable<Readonly<{ removedTabId: number }>>;
  tabAttached$: Observable<Readonly<{ tabId: number }>>;
  tabDetached$: Observable<Readonly<{ tabId: number; oldWindowId: number }>>;
  /** The newly focused window's id, or `-1` for none. */
  windowFocusChanged$: Observable<number>;
  windowRemoved$: Observable<number>;
  /** The id of each tab a frame of which had the autofill scripts injected. */
  frameInjected$: Observable<number>;
  /** Every window with its tabs: the browser's answer to what the signals above leave unclear. */
  getWindows: () => Promise<readonly ObservedWindow[]>;
  /** Called when `getWindows` fails. The reconciliation yields no events and the facts stand. */
  onReconcileError: (error: unknown) => void;
  /** Called when the reducer forgets a removed tab while a late signal for it could still arrive. */
  onRecentRemovalEvicted: RecentRemovalEvicted;
}>;

/** What the reducer delivers, in the order it is meant to be applied. */
export type TabSignal =
  /** An event for one tab. `signedIn` is the extension's state when it was derived. */
  | Readonly<{
      kind: typeof TabSignalKind.Tab;
      tabId: number;
      event: TabLifecycleEvent;
      signedIn: boolean;
    }>
  | Readonly<{
      kind: typeof TabSignalKind.All;
      event: Extract<TabLifecycleEvent, { kind: typeof TabEvent.Login | typeof TabEvent.Logout }>;
      signedIn: boolean;
    }>
  /** The tab does not exist. Nothing follows for it. */
  | Readonly<{ kind: typeof TabSignalKind.Removed; tabId: number }>
  /**
   * A frame of the tab had the scripts injected. `signedIn` is the extension's state at
   * the time of injection.
   */
  | Readonly<{ kind: typeof TabSignalKind.Injected; tabId: number; signedIn: boolean }>;
