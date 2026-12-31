import { Subject, Subscription } from "rxjs";

import { TabState } from "../enums";
import type { AutofillTimings, TabEdge } from "../types";

import { TabEvent, TabSignalKind } from "./enums";
import { tabLifecycle } from "./machine.rx";
import type { TabLifecycleEvent, TabSignal } from "./types";

/**
 * The lifecycle of every tab, as `lifecycle/design.md` describes it in "The tab lifecycle". It
 * runs one machine per tab on the signals it is given, and reports the machines' edges.
 *
 * A tab's machine is created on its first event, or when a frame of the tab has the autofill scripts
 * injected, whichever comes first, from `Frozen` or `Cold` according to whether anyone is signed in.
 * It ends with the tab. A machine created while anyone is signed in reports its creation as an edge
 * from `Frozen` to `Cold` (cause `Seed`), so a consumer hears of every tab that is not frozen, and a
 * tab it has heard nothing of is frozen. A signal that reaches every tab, such as a logout, reaches
 * them one at a time.
 *
 * A signal for a tab must not follow the tab's removal, or it starts a machine that nothing ends.
 * The reducer applies signals in an order that keeps this true, and ignores a frame injection into a
 * tab it has seen removed.
 */
export class TabLifecycles implements Disposable {
  private readonly machines = new Map<
    number,
    Readonly<{ events: Subject<TabLifecycleEvent>; subscription: Subscription }>
  >();
  private signedIn = false;
  private disposed = false;

  private readonly edgeReported = new Subject<readonly [number, TabEdge]>();
  private readonly tabRemoved = new Subject<number>();

  /**
   * Each state change of each tab, with its tab's id. A tab created while anyone is signed in
   * reports its creation as a change from `Frozen` to `Cold`.
   *
   * A listener may send a tab an event while hearing one of its changes. The change that follows is
   * delivered at once, inside the delivery of the first, so a listener subscribed after the one that
   * sent the event hears the later change before the earlier one. A listener that needs the changes
   * in order queues them, as the monitoring controller does.
   */
  readonly tabLifecycleChanged$ = this.edgeReported.asObservable();

  /**
   * The id of each tab that is removed. It ends the tab's machine, and nothing follows for the tab,
   * so it is also what ends anything else that holds the tab's state.
   */
  readonly tabRemoved$ = this.tabRemoved.asObservable();

  constructor(private readonly timings: Pick<AutofillTimings, "settleMs$" | "coolDownMs$">) {}

  /** Applies a signal. Nothing follows once the lifecycles are disposed. */
  apply(signal: TabSignal): void {
    if (this.disposed) {
      return;
    }
    switch (signal.kind) {
      case TabSignalKind.Tab:
        this.signedIn = signal.signedIn;
        this.machine(signal.tabId).next(signal.event);
        break;

      case TabSignalKind.All:
        this.signedIn = signal.signedIn;
        for (const { events } of [...this.machines.values()]) {
          events.next(signal.event);
        }
        break;

      case TabSignalKind.Injected:
        this.signedIn = signal.signedIn;
        this.machine(signal.tabId);
        break;

      case TabSignalKind.Removed:
        this.machines.get(signal.tabId)?.subscription.unsubscribe();
        this.machines.delete(signal.tabId);
        this.tabRemoved.next(signal.tabId);
        break;
    }
  }

  /**
   * Notifies the tab lifecycle that the user initiated a fill command targeting
   * its content.
   */
  command(tabId: number): void {
    if (this.disposed) {
      return;
    }
    this.machines.get(tabId)?.events.next({ kind: TabEvent.Command });
  }

  /**
   * Notifies the tab lifecycle that the user interacted with the tab's page. An interaction never
   * starts a machine: a tab without one is not settling.
   */
  interact(tabId: number): void {
    if (this.disposed) {
      return;
    }
    this.machines.get(tabId)?.events.next({ kind: TabEvent.Interact });
  }

  [Symbol.dispose](): void {
    this.disposed = true;
    for (const { subscription } of this.machines.values()) {
      subscription.unsubscribe();
    }
    this.machines.clear();
    this.edgeReported.complete();
    this.tabRemoved.complete();
  }

  private machine(tabId: number): Subject<TabLifecycleEvent> {
    const existing = this.machines.get(tabId);
    if (existing) {
      return existing.events;
    }

    const events = new Subject<TabLifecycleEvent>();
    const subscription = new Subscription();
    // The machine is recorded before it is subscribed: a cold seed is reported on subscription, and
    // whatever hears it must find the machine in place.
    this.machines.set(tabId, { events, subscription });
    const seed = this.signedIn ? TabState.Cold : TabState.Frozen;
    subscription.add(
      events.pipe(tabLifecycle(seed, this.timings)).subscribe((edge) => {
        this.edgeReported.next([tabId, edge]);
      }),
    );
    return events;
  }
}
