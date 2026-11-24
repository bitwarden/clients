import { Observable, Subject, Subscription } from "rxjs";
import { filter, map, skip, take } from "rxjs/operators";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { StateProvider } from "@bitwarden/state";

import { BrowserApi } from "../../platform/browser/browser-api";
import { AutofillerCommand, AutofillLifecycleCommand } from "../enums/autofill-message.enums";
import { AutofillPort } from "../enums/autofill-port.enum";
import { accountEvents$, AutofillTimings, defaultTimings } from "../lifecycle";
import { CompletionScope, completes, lifecycleCompletions } from "../lifecycle/completion";
import { FrameRef, MonitoringController } from "../lifecycle/monitoring";
import { feedTabLifecycles, ReducerSources, signedIn, TabLifecycles } from "../lifecycle/tab";
import { pageTransitionResolver, TransitionReport } from "../lifecycle/transition-buffer";
import {
  tabActivated$,
  tabAttached$,
  tabCreated$,
  tabDetached$,
  tabRemoved$ as browserTabRemoved$,
  tabReplaced$,
  windowFocusChanged$,
  portConnected$,
  portDisconnected$,
  windowRemoved$,
} from "../rx";

import {
  AutomatedLoginStepReady,
  AutomationWorkflow,
  AutofillLifecycleService,
  AutoSubmitFlowComplete,
  AutoSubmitInvalidated,
  PageTransitionResolved,
} from "./abstractions/autofill-lifecycle.service";

export class DefaultAutofillLifecycleService implements AutofillLifecycleService, Disposable {
  /** Each frame whose scripts have finished injecting. */
  private readonly frameInjected$ = new Subject<FrameRef>();

  /** Emits when the autofill scripts are about to be injected into every frame anew. */
  private readonly scriptsReloading$ = new Subject<void>();

  /** The subscriptions that `init()` starts. They last until the service is disposed. */
  private readonly subscriptions = new Subscription();

  /** Page transitions reported by page-lifecycle monitors (e.g. the autofiller). */
  private readonly pageTransition$ = new Subject<Omit<TransitionReport, "userId">>();

  /** Each page transition that resolved into a fill opportunity. */
  private readonly pageTransitionResolvedSubject$ = new Subject<PageTransitionResolved>();

  /**
   * Each completion of a lifecycle, as it occurs. It replays nothing, so a subscriber hears only the
   * completions that follow its subscription.
   */
  private readonly completionSubject$ = new Subject<CompletionScope>();

  /**
   * Automated-login step-ready facts reported by a validating workflow background (e.g. auto-submit
   * login).
   */
  private readonly stepReadyReports$ = new Subject<AutomatedLoginStepReady>();

  /**
   * Auto-submit flow-complete facts reported by the validating auto-submit background.
   */
  private readonly autoSubmitFlowCompleteReports$ = new Subject<AutoSubmitFlowComplete>();

  /**
   * Auto-submit invalidation facts reported by the validating auto-submit background.
   */
  private readonly autoSubmitInvalidatedReports$ = new Subject<AutoSubmitInvalidated>();

  /**
   * Emits each page transition that resolved into a fill opportunity.
   */
  readonly pageTransitionResolved$: Observable<PageTransitionResolved> =
    this.pageTransitionResolvedSubject$.asObservable();

  readonly lifecycleEnded$ = (tabId: number, frameId: number | undefined): Observable<void> =>
    this.completionSubject$.pipe(
      filter((scope) => completes(scope, { tabId, frameId })),
      take(1),
      map((): void => undefined),
    );

  /**
   * Emits each automated-login step-ready fact for the orchestrator to interpret.
   */
  readonly automatedLoginStepReady$: Observable<AutomatedLoginStepReady> =
    this.stepReadyReports$.asObservable();

  /**
   * Emits each auto-submit flow-complete fact for the lifecycle state machine to interpret.
   */
  readonly autoSubmitFlowComplete$: Observable<AutoSubmitFlowComplete> =
    this.autoSubmitFlowCompleteReports$.asObservable();

  /**
   * Emits each auto-submit invalidation fact for the lifecycle state machine to interpret.
   */
  readonly autoSubmitInvalidated$: Observable<AutoSubmitInvalidated> =
    this.autoSubmitInvalidatedReports$.asObservable();

  readonly monitoring$ = (tabId: number): Observable<boolean> =>
    this.controller.tabMonitoring$(tabId);

  /** Whether `init()` has run. The subscriptions it starts, and the stored buffer, have one owner. */
  private initialized = false;

  /** Whether the service has warned that the browser supplies no document id. It warns once. */
  private warnedOfMissingDocumentId = false;

  /** Resolves page transitions from the signals, once `init()` has them in place. */
  private readonly resolvePageTransitions: ReturnType<typeof pageTransitionResolver>;

  /** The lifecycles of all tabs. */
  private readonly lifecycles: TabLifecycles;

  /** Tracks the frames and issues their start and stop commands. */
  private readonly controller: MonitoringController;

  constructor(
    private authService: AuthService,
    private logService: LogService,
    private accountService: AccountService,
    private stateProvider: StateProvider,
    private timings: Pick<
      AutofillTimings,
      "settleMs$" | "coolDownMs$" | "transitionMaxAgeMs$"
    > = defaultTimings,
  ) {
    this.lifecycles = new TabLifecycles(timings);
    this.resolvePageTransitions = pageTransitionResolver({
      stateProvider,
      now: () => Date.now(),
      maxAgeMs$: timings.transitionMaxAgeMs$,
      onStorageFailure: (error) =>
        this.logService.error("Transition buffer storage failed; continuing in memory.", error),
    });
    // The controller subscribes in the constructor so that it captures every edge that `init()` later
    // causes. The lifecycles' edge stream does not replay edges to a late subscriber.
    this.controller = new MonitoringController(
      {
        tabLifecycleChanged$: this.lifecycles.tabLifecycleChanged$,
        tabRemoved$: this.lifecycles.tabRemoved$,
        frameInjected$: this.frameInjected$,
        portConnected$: portConnected$().pipe(
          filter((port) => port.name === AutofillPort.InjectedScript),
        ),
        portDisconnected$,
        scriptsReloading$: this.scriptsReloading$,
      },
      (error) => {
        // FIXME: Recover from this failure here, by rebuilding the controller. The recovery is
        // deferred until the plan is complete. See "Recovery from a failed signal is deferred" in
        // DECISIONS-active-tab-lifecycle.md.
        this.logService.error(error);
      },
    );
  }

  /**
   * Starts the service's subscriptions. They last until the service is disposed. A second call
   * logs a warning and does nothing.
   */
  init() {
    if (this.initialized) {
      this.logService.warning("AutofillLifecycleService.init was called more than once; ignored.");
      return;
    }
    this.initialized = true;

    this.subscriptions.add(
      this.controller.commands$.subscribe((frame) =>
        this.sendToFrame(
          frame,
          frame.command === "start"
            ? AutofillLifecycleCommand.start
            : AutofillLifecycleCommand.stop,
        ),
      ),
    );

    // Completion reads its own subscription of the accounts. It must not share the resolver's: the
    // accounts' first observation replays to each subscriber, and the reduction needs it. It, like
    // the frames above, subscribes before the lifecycles are fed.
    this.subscriptions.add(
      lifecycleCompletions({
        accountEvents$: accountEvents$(
          this.accountService.activeAccount$,
          this.authService.authStatuses$,
        ),
        tabRemoved$: this.lifecycles.tabRemoved$,
        frameLost$: this.controller.frameLost$,
      }).subscribe({
        next: (scope) => this.completionSubject$.next(scope),
        error: (error: unknown) => {
          // FIXME: Recover from this failure here, by resubscribing with backoff. The recovery is
          // deferred until the plan is complete. See "Recovery from a failed signal is deferred"
          // in DECISIONS-active-tab-lifecycle.md.
          this.logService.error(error);
        },
      }),
    );

    // The buffer is stored, and every subscription writes the same record: this is the only one.
    // It, like the frames above, subscribes before the lifecycles are fed: their edge stream does
    // not replay what a late subscriber missed.
    this.subscriptions.add(
      this.resolvePageTransitions({
        report$: this.pageTransition$,
        accountEvents$: accountEvents$(
          this.accountService.activeAccount$,
          this.authService.authStatuses$,
        ),
        tabLifecycleChanged$: this.lifecycles.tabLifecycleChanged$,
        tabRemoved$: this.lifecycles.tabRemoved$,
        frameLost$: this.controller.frameLost$,
        scriptsReloading$: this.scriptsReloading$,
      }).subscribe({
        next: (transition) => this.pageTransitionResolvedSubject$.next(transition),
        error: (error: unknown) => {
          // FIXME: Recover from this failure here, by resubscribing with backoff. The recovery is
          // deferred until the plan is complete. See "Recovery from a failed signal is deferred"
          // in DECISIONS-active-tab-lifecycle.md.
          this.logService.error(error);
        },
      }),
    );

    this.subscriptions.add(
      feedTabLifecycles(this.lifecycles, this.tabSignalSources()).subscribe({
        error: (error: unknown) => {
          // FIXME: Recover from this failure here, by resubscribing with backoff. The recovery is
          // deferred until the plan is complete. See "Recovery from a failed signal is deferred"
          // in DECISIONS-active-tab-lifecycle.md.
          this.logService.error(error);
        },
      }),
    );

    // When every account is signed out, every tab is frozen and its monitors stop. The autofiller is
    // not an `AutofillMonitor`, so it does not stop with them. It receives `disable` in every known
    // frame. The first value is the state at startup, not a change, so an extension that starts
    // signed out sends no `disable`.
    //
    // FIXME: This subscription has no error handler, and a failure ends it. Recover from it here,
    // by resubscribing with backoff. The recovery is deferred until the plan is complete. See
    // "Recovery from a failed signal is deferred" in DECISIONS-active-tab-lifecycle.md.
    this.subscriptions.add(
      signedIn(this.authService.authStatuses$)
        .pipe(
          skip(1),
          filter((isSignedIn) => !isSignedIn),
        )
        .subscribe(() => this.broadcastToInjectedScripts({ command: AutofillerCommand.disable })),
    );
  }

  /**
   * Ends the service's subscriptions, completes the subjects that carry injections, reloads, page
   * transitions and completions, and disposes the lifecycles and the controller.
   */
  [Symbol.dispose](): void {
    this.subscriptions.unsubscribe();
    this.controller[Symbol.dispose]();
    this.lifecycles[Symbol.dispose]();
    this.frameInjected$.complete();
    this.pageTransition$.complete();
    this.pageTransitionResolvedSubject$.complete();
    this.completionSubject$.complete();
    this.scriptsReloading$.complete();
  }

  reportPageTransition(
    tab: chrome.tabs.Tab,
    frameId: number | undefined,
    documentId: string | undefined,
  ) {
    // The buffer stamps the account. A report that names no tab or no document cannot be stamped
    // or validated, and `registerTransition` drops it.
    if (!documentId && !this.warnedOfMissingDocumentId) {
      this.warnedOfMissingDocumentId = true;
      this.logService.warning(
        "The browser reported no document id for a page transition; such transitions are dropped.",
      );
    }
    this.pageTransition$.next({ tabId: tab?.id, frameId, documentId, url: tab?.url });
  }

  reportCommand(tab: chrome.tabs.Tab) {
    if (tab?.id != null) {
      this.lifecycles.command(tab.id);
    }
  }

  reportAutomatedLoginStepReady(
    tab: chrome.tabs.Tab,
    frameId: number | undefined,
    frameUrl: string | undefined,
    workflow: AutomationWorkflow,
  ) {
    const tabId = tab?.id;
    // A step-ready fact without a tab id or URL cannot target a secure operation downstream.
    if (!tabId || !frameUrl) {
      return;
    }

    // prevent shared rx consumers from mutating a shared message
    this.stepReadyReports$.next(Object.freeze({ tab, tabId, frameId, frameUrl, workflow }));
  }

  reportAutoSubmitFlowComplete(tabId: number | undefined, host: string | undefined) {
    // A flow-complete fact without a tab id or host cannot be coordinated downstream.
    if (tabId == null || !host) {
      return;
    }

    // prevent shared rx consumers from mutating a shared message
    this.autoSubmitFlowCompleteReports$.next(Object.freeze({ tabId, host }));
  }

  reportAutoSubmitInvalidated(tabId: number | undefined, host?: string) {
    // An invalidation fact without a tab id cannot be coordinated downstream.
    if (tabId == null) {
      return;
    }

    // A host retires a single member; its absence retires the whole flow.
    const invalidation: AutoSubmitInvalidated = host
      ? { kind: "host", tabId, host }
      : { kind: "flow", tabId };

    // prevent shared rx consumers from mutating a shared message
    this.autoSubmitInvalidatedReports$.next(Object.freeze(invalidation));
  }

  /**
   * Reports that a frame's scripts have finished injecting. If the frame's tab is in a monitoring
   * state, the frame starts now. Otherwise it starts when the tab enters one. A frame in a removed
   * tab is ignored. Call it once for each injection.
   */
  startMonitoringFrame(tab: chrome.tabs.Tab, frameId: number) {
    this.frameInjected$.next({ tab, frameId });
    return Promise.resolve();
  }

  /**
   * Reports that the autofill scripts are about to be injected into every frame anew. The scripts
   * in place are replaced, so the service forgets every frame and disconnects every port. It sends
   * no stop command. A frame injected afterwards starts if its tab is in a monitoring state. Call
   * it before re-injecting the scripts into open tabs.
   */
  scriptsReloading() {
    this.scriptsReloading$.next();
  }

  /**
   * The signals that drive the tab lifecycles: the browser's tab and window events, a way to read
   * the browser's windows, and whether any account is signed in.
   */
  private tabSignalSources(): ReducerSources {
    return {
      signedIn$: signedIn(this.authService.authStatuses$),
      tabActivated$: tabActivated$(),
      tabCreated$: tabCreated$(),
      tabRemoved$: browserTabRemoved$(),
      tabReplaced$: tabReplaced$(),
      tabAttached$: tabAttached$(),
      tabDetached$: tabDetached$(),
      windowFocusChanged$: windowFocusChanged$(),
      windowRemoved$: windowRemoved$(),
      getWindows: () => BrowserApi.getWindows(),
      onReconcileError: (error) =>
        this.logService.warning(`Autofill could not read the browser's windows: ${error}`),
    };
  }

  /** Sends a command to every known frame, without waiting for a reply. */
  private broadcastToInjectedScripts(message: { command: string }) {
    for (const frame of this.controller.frames()) {
      this.sendToFrame(frame, message.command);
    }
  }

  /**
   * Sends a command to one frame without waiting for a reply. A command that cannot be delivered is
   * not an error.
   */
  private sendToFrame({ tab, frameId }: FrameRef, command: string) {
    BrowserApi.tabSendMessage(
      tab,
      { command },
      frameId !== undefined ? { frameId } : undefined,
    ).catch((error) => this.logService.error(error));
  }
}
