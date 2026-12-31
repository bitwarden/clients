import {
  defer,
  distinctUntilChanged,
  filter,
  map,
  Observable,
  startWith,
  Subject,
  Subscription,
} from "rxjs";

// Imported from the module's enums, not its barrel: the barrel also exports the content-script
// sensors and their polyfill import, which must not be bundled into the background.
import type { Sensor } from "../../content/monitoring/enums";
import type { IdentifiedTab } from "../../types";
import { isIdentifiedTab } from "../../utils";
import { RecentRemovalEvicted, RecentRemovals } from "../recent-removals";
import type { TabEdge } from "../types";

import { MonitoringEventKind } from "./enums";
import { monitoringEvents$ } from "./monitoring-controller.rx";
import type {
  FrameCommand,
  FrameLost,
  FrameRef,
  MonitoringControllerSources,
  MonitoringEvent,
} from "./types";
import { NO_SENSORS, sameSensors, sensorsAfter, sentSensors } from "./utils";

/** The key of a frame within its tab. A frame without an id is distinct from frame 0. */
const frameKey = (frameId: number | undefined): number => frameId ?? -1;

type Frame = {
  tab: chrome.tabs.Tab;
  frameId: number | undefined;
  /** The frame's open connections from injected scripts. */
  ports: Set<chrome.runtime.Port>;
  /** The enabled set the frame was last sent. Empty until it is first sent one. */
  sensors: ReadonlySet<Sensor>;
};

/**
 * Decides each frame's enabled set, and tracks those frames. See `lifecycle/design.md`, "Routing"
 * and "Triggers".
 *
 * A frame is known from the moment its scripts finish injecting or its first port connects. It
 * stays known until its last port disconnects, its tab is removed, or the scripts begin reloading.
 *
 * The controller keeps no tab state. Each edge a tab takes says which sensors the tab's frames are
 * eligible for ({@link sensorsAfter}), and the controller keeps that, an interpretation of the edge,
 * until the next one. A tab becomes known to the controller only when it takes an edge; until then
 * monitoring is not running in it, and its enabled set is {@link NO_SENSORS}. The controller's
 * output is each tab's enabled set: its eligible sensors, less navigation while the
 * autofill-on-page-load setting is off ({@link sentSensors}).
 *
 * A known frame is sent its tab's enabled set whenever that set differs from the one the frame was
 * last sent. A frame whose scripts finish injecting is always sent it, because the scripts may be
 * new to a document that was sent a set before. The injection and the tab's edge can arrive in
 * either order; both leave the frame with its tab's current set.
 *
 * A recently removed tab ({@link RecentRemovals}) stays removed, and its enabled set is empty.
 * Scripts that finish injecting after their tab closed create no frame.
 *
 * The controller subscribes to its sources when it is constructed, and applies their events one at
 * a time, in the order they arrive, even when applying one causes another
 * ({@link monitoringEvents$}). It updates a frame's state before it reports the frame's command or
 * loss, so a listener of either reads {@link frameSensors} for that frame as it is after the event.
 * It updates a tab's eligible sensors, and reports the tab's enabled set on {@link tabSensors$},
 * before it commands the tab's frames. See `patterns.md`, "The controller".
 */
export class MonitoringController implements Disposable {
  private readonly tabs = new Map<number, Map<number, Frame>>();
  /**
   * The sensors each tab's frames are eligible for, as its last edge decided. A tab with no entry
   * has taken no edge.
   */
  private readonly eligibleSensors = new Map<number, ReadonlySet<Sensor>>();
  private readonly removedTabs: RecentRemovals;
  private navigationEnabled = false;
  private readonly ports = new Set<chrome.runtime.Port>();
  private readonly subscription: Subscription;
  private readonly pending: MonitoringEvent[] = [];
  private applying = false;

  private readonly commandIssued = new Subject<FrameCommand>();
  private readonly frameLostSubject = new Subject<FrameLost>();
  /**
   * The id of each tab whose enabled set may have changed, or `undefined` when every tab's may
   * have.
   */
  private readonly tabSensorsChanged = new Subject<number | undefined>();

  /** Each frame's enabled set, in the order sent. */
  readonly commands$: Observable<FrameCommand> = this.commandIssued.asObservable();

  /**
   * Each frame that no longer exists, or that no longer holds a connection: its last port
   * disconnected, or its tab was removed. No command is issued for a lost frame. A reload of
   * the scripts forgets every frame without reporting a loss, because the frames are still there.
   */
  readonly frameLost$: Observable<FrameLost> = this.frameLostSubject.asObservable();

  /**
   * @param sources - The events the controller reads.
   * @param onError - Called when a source fails. The controller then reads no further events and
   * keeps its current state. It is not called for an error thrown while applying an event.
   * @param onRecentRemovalEvicted - Called when the controller forgets a removed tab while a late
   * signal for it could still arrive.
   */
  constructor(
    sources: MonitoringControllerSources,
    onError: (error: unknown) => void,
    onRecentRemovalEvicted: RecentRemovalEvicted,
  ) {
    this.removedTabs = new RecentRemovals(onRecentRemovalEvicted);
    this.subscription = monitoringEvents$(sources).subscribe({
      next: (event) => this.enqueue(event),
      error: onError,
    });
  }

  /** The enabled set the frame was last sent. Empty for an unknown frame. */
  frameSensors(tabId: number, frameId: number | undefined): ReadonlySet<Sensor> {
    return this.tabs.get(tabId)?.get(frameKey(frameId))?.sensors ?? NO_SENSORS;
  }

  /**
   * The tab's enabled set: its current value when subscribed, then each change. An unknown or
   * removed tab's set is empty. The tab's last edge decides it, not its frames, so a tab has its set
   * before any frame is sent it. Completes when the controller is disposed.
   */
  tabSensors$(tabId: number): Observable<ReadonlySet<Sensor>> {
    return defer(() =>
      this.tabSensorsChanged.pipe(
        filter((changed) => changed === undefined || changed === tabId),
        startWith(tabId),
        map(() => this.sensorsOf(tabId)),
        distinctUntilChanged(sameSensors),
      ),
    );
  }

  /** Every known frame. */
  frames(): FrameRef[] {
    const frames = [...this.tabs.values()].flatMap((tabFrames) => [...tabFrames.values()]);
    return frames.map(({ tab, frameId }) => ({ tab, frameId }));
  }

  /**
   * Stops reading the sources, forgets every frame and tab, and completes {@link commands$},
   * {@link frameLost$}, and every {@link tabSensors$} stream. Sends no command.
   */
  [Symbol.dispose](): void {
    this.subscription.unsubscribe();
    this.tabs.clear();
    this.eligibleSensors.clear();
    this.removedTabs.clear();
    this.ports.clear();
    this.pending.length = 0;
    this.commandIssued.complete();
    this.frameLostSubject.complete();
    this.tabSensorsChanged.complete();
  }

  /**
   * Applies events one at a time. An event that arrives while another is being applied, because
   * applying it caused one, waits its turn.
   */
  private enqueue(event: MonitoringEvent): void {
    this.pending.push(event);
    if (this.applying) {
      return;
    }
    this.applying = true;
    try {
      for (let next = this.pending.shift(); next; next = this.pending.shift()) {
        this.apply(next);
      }
    } finally {
      this.applying = false;
    }
  }

  private apply(event: MonitoringEvent): void {
    switch (event.kind) {
      case MonitoringEventKind.TabChanged:
        return this.tabChanged(event.tabId, event.edge);
      case MonitoringEventKind.TabRemoved:
        return this.tabRemoved(event.tabId);
      case MonitoringEventKind.FrameInjected:
        return this.frameInjected(event.tab, event.frameId);
      case MonitoringEventKind.PortConnected:
        return this.portConnected(event.port);
      case MonitoringEventKind.PortDisconnected:
        return this.portDisconnected(event.port);
      case MonitoringEventKind.ScriptsReloading:
        return this.forgetAllFrames();
      case MonitoringEventKind.NavigationEnabledChanged:
        this.navigationEnabled = event.navigationEnabled;
        return this.environmentChanged();
    }
  }

  /**
   * Records the sensors the edge makes the tab's frames eligible for, and sends its frames the new
   * enabled set if it changed.
   */
  private tabChanged(tabId: number, edge: TabEdge): void {
    if (this.removedTabs.has(tabId)) {
      return;
    }
    this.eligibleSensors.set(tabId, sensorsAfter(edge));
    this.tabSensorsChanged.next(tabId);
    this.reconcileTab(tabId);
  }

  /**
   * Follows a change that every tab's enabled set depends on: sends each known frame its tab's set
   * if it changed.
   */
  private environmentChanged(): void {
    this.tabSensorsChanged.next(undefined);
    for (const tabId of [...this.tabs.keys()]) {
      this.reconcileTab(tabId);
    }
  }

  /** Forgets the tab and its frames, and reports each frame as lost. */
  private tabRemoved(tabId: number): void {
    this.eligibleSensors.delete(tabId);
    this.removedTabs.add(tabId);
    this.tabSensorsChanged.next(tabId);
    const frames = this.tabs.get(tabId);
    this.tabs.delete(tabId);
    for (const frame of frames?.values() ?? []) {
      this.frameLostSubject.next({ tabId, frameId: frame.frameId });
    }
  }

  /** Records the frame, and sends it its tab's enabled set, which is empty for an unknown tab. */
  private frameInjected(tab: chrome.tabs.Tab, frameId: number | undefined): void {
    if (!isIdentifiedTab(tab) || this.removedTabs.has(tab.id)) {
      return;
    }
    this.command(this.frame(tab, frameId), this.sensorsOf(tab.id));
  }

  /**
   * Records the port against its frame, and sends the frame its tab's enabled set if it differs
   * from the one the frame was last sent.
   *
   * A replacement document can finish injecting before the old document's last port disconnects.
   * That disconnect then removes the frame, so the new document's first port must add the frame
   * again and send it its set.
   */
  private portConnected(port: chrome.runtime.Port): void {
    this.ports.add(port);
    const tab = port.sender?.tab;
    if (tab == null || !isIdentifiedTab(tab) || this.removedTabs.has(tab.id)) {
      return;
    }
    const frame = this.frame(tab, port.sender?.frameId);
    frame.ports.add(port);
    this.reconcileFrame(frame);
  }

  /** Removes the port, and reports the frame as lost if it was the frame's last port. */
  private portDisconnected(port: chrome.runtime.Port): void {
    this.ports.delete(port);
    const tabId = port.sender?.tab?.id;
    if (tabId == null) {
      return;
    }
    const frames = this.tabs.get(tabId);
    const frame = frames?.get(frameKey(port.sender?.frameId));
    if (!frames || !frame) {
      return;
    }
    if (!frame.ports.delete(port) || frame.ports.size > 0) {
      return;
    }
    frames.delete(frameKey(frame.frameId));
    if (frames.size === 0) {
      this.tabs.delete(tabId);
    }
    this.frameLostSubject.next({ tabId, frameId: frame.frameId });
  }

  /**
   * Forgets every frame and disconnects every port. Reports no loss and sends no command. Each tab
   * keeps the sensors it is eligible for, so a frame injected afterwards is sent its tab's enabled
   * set.
   */
  private forgetAllFrames(): void {
    const live = [...this.ports];
    this.ports.clear();
    this.tabs.clear();
    live.forEach((port) => port.disconnect());
  }

  /** The tab's frame, recorded if it is not known yet. */
  private frame(tab: IdentifiedTab, frameId: number | undefined): Frame {
    const tabId = tab.id;
    let frames = this.tabs.get(tabId);
    if (!frames) {
      frames = new Map();
      this.tabs.set(tabId, frames);
    }
    let frame = frames.get(frameKey(frameId));
    if (!frame) {
      frame = { tab, frameId, ports: new Set(), sensors: NO_SENSORS };
      frames.set(frameKey(frameId), frame);
    }
    frame.tab = tab;
    return frame;
  }

  /** The tab's enabled set as things stand. */
  private sensorsOf(tabId: number): ReadonlySet<Sensor> {
    if (this.removedTabs.has(tabId)) {
      return NO_SENSORS;
    }
    const eligible = this.eligibleSensors.get(tabId);
    return eligible ? sentSensors(eligible, this.navigationEnabled) : NO_SENSORS;
  }

  /** Sends each of the tab's known frames its tab's enabled set, if it changed. */
  private reconcileTab(tabId: number): void {
    for (const frame of [...(this.tabs.get(tabId)?.values() ?? [])]) {
      this.reconcileFrame(frame);
    }
  }

  /** Sends the frame its tab's enabled set, if it differs from the one it was last sent. */
  private reconcileFrame(frame: Frame): void {
    const tabId = frame.tab.id;
    if (tabId === undefined) {
      return;
    }
    const sensors = this.sensorsOf(tabId);
    if (!sameSensors(frame.sensors, sensors)) {
      this.command(frame, sensors);
    }
  }

  private command(frame: Frame, sensors: ReadonlySet<Sensor>): void {
    frame.sensors = sensors;
    this.commandIssued.next({ tab: frame.tab, frameId: frame.frameId, sensors: [...sensors] });
  }
}
