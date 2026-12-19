import type { Observable } from "rxjs";

// Imported from the module's enums, not its barrel: the barrel also exports the content-script
// sensors and their polyfill import, which must not be bundled into the background.
import type { Sensor } from "../../content/monitoring/enums";
import type { TabEdge } from "../types";

import type { MonitoringEventKind } from "./enums";

/** A frame in a tab. */
export type FrameRef = Readonly<{
  tab: chrome.tabs.Tab;
  /** The browser's frame id. A frame without an id is distinct from frame 0. */
  frameId: number | undefined;
}>;

/** A command carrying one frame's complete enabled set. An empty set leaves nothing live. */
export type FrameCommand = FrameRef & Readonly<{ sensors: readonly Sensor[] }>;

/** A frame the controller no longer tracks. */
export type FrameLost = Readonly<{ tabId: number; frameId: number | undefined }>;

/** The events a `MonitoringController` reads. It subscribes to each stream once, and to `portDisconnected$` once for each port. */
export type MonitoringControllerSources = Readonly<{
  /** Each state change of each tab (e.g from `TabLifecycles.tabLifecycleChanged$`). */
  tabLifecycleChanged$: Observable<readonly [tabId: number, edge: TabEdge]>;
  /** The id of each removed tab, from `TabLifecycles.tabRemoved$`. */
  tabRemoved$: Observable<number>;
  /** Each frame whose scripts have finished injecting. */
  frameInjected$: Observable<FrameRef>;
  /** Each port opened by the extension's injected scripts. The caller selects them by port name. */
  portConnected$: Observable<chrome.runtime.Port>;
  /**
   * Emits when the script at the other end of the port disconnects. The controller subscribes when
   * the port connects, and takes the first emission.
   */
  portDisconnected$: (port: chrome.runtime.Port) => Observable<unknown>;
  /**
   * Emits when the extension is about to inject its scripts into every frame anew, as after the
   * user signs in or the inline menu setting changes. The scripts in place are replaced, so the controller forgets every
   * frame and disconnects every port.
   */
  scriptsReloading$: Observable<unknown>;
  /**
   * Whether the navigation sensor may be enabled, as the autofill-on-page-load setting decides: its
   * current value, then each change.
   */
  navigationEnabled$: Observable<boolean>;
}>;

/** An event the controller applies. See `monitoringEvents$`. */
export type MonitoringEvent =
  | Readonly<{ kind: typeof MonitoringEventKind.TabChanged; tabId: number; edge: TabEdge }>
  | Readonly<{ kind: typeof MonitoringEventKind.TabRemoved; tabId: number }>
  | Readonly<{
      kind: typeof MonitoringEventKind.FrameInjected;
      tab: chrome.tabs.Tab;
      frameId: number | undefined;
    }>
  | Readonly<{ kind: typeof MonitoringEventKind.PortConnected; port: chrome.runtime.Port }>
  | Readonly<{ kind: typeof MonitoringEventKind.PortDisconnected; port: chrome.runtime.Port }>
  | Readonly<{ kind: typeof MonitoringEventKind.ScriptsReloading }>
  | Readonly<{
      kind: typeof MonitoringEventKind.NavigationEnabledChanged;
      navigationEnabled: boolean;
    }>;
