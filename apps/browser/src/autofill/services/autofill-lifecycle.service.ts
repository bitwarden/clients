import { Observable, of, Subject, Subscription } from "rxjs";
import { distinctUntilChanged, filter, map, switchMap, take } from "rxjs/operators";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { StateProvider } from "@bitwarden/state";

import { BrowserApi } from "../../platform/browser/browser-api";
// Imported from the module's enums to avoid importing content script logic into the background.
import { Activity, MonitoringCommand, Sensor } from "../content/monitoring/enums";
import type { LoadVerifiedMessage, MonitorMessage } from "../content/monitoring/types";
import { AutofillPort } from "../enums/autofill-port.enum";
import {
  accountEvents$,
  AutofillTimings,
  defaultTimings,
  RecentRemovalEvicted,
} from "../lifecycle";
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

  /** Page transitions reported by the navigation sensor. */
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

  readonly monitoring$ = (
    tabId: number,
    sensors: readonly [Sensor, ...Sensor[]] = [Sensor.FillTargeting],
  ): Observable<boolean> =>
    this.controller.tabSensors$(tabId).pipe(
      map((enabled) => sensors.every((sensor) => enabled.has(sensor))),
      distinctUntilChanged(),
    );

  /** Whether `init()` has run. The subscriptions it starts, and the stored buffer, have one owner. */
  private initialized = false;

  /** Whether the service has warned that the browser supplies no document id. It warns once. */
  private warnedOfMissingDocumentId = false;

  /** Resolves page transitions from the signals, once `init()` has them in place. */
  private readonly resolvePageTransitions: ReturnType<typeof pageTransitionResolver>;

  /** The lifecycles of all tabs. */
  private readonly lifecycles: TabLifecycles;

  /** Tracks the frames and decides their enabled sets. */
  private readonly controller: MonitoringController;

  constructor(
    private authService: AuthService,
    private logService: LogService,
    private accountService: AccountService,
    private stateProvider: StateProvider,
    private autofillSettingsService: AutofillSettingsServiceAbstraction,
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
        navigationEnabled$: this.navigationEnabled$(),
      },
      (error) => {
        // FIXME: Recover from this failure here, by rebuilding the controller. The recovery is
        // deferred until the plan is complete. See "Recovery from a failed signal is deferred" in
        // DECISIONS-active-tab-lifecycle.md.
        this.logService.error(error);
      },
      this.warnOfRecentRemovalEvicted("monitoring controller"),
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
      this.controller.commands$.subscribe((frame) => {
        const message: MonitorMessage = {
          command: MonitoringCommand.Monitor,
          sensors: [...frame.sensors],
        };
        this.sendToFrame(frame, message);
      }),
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

  reportActivity(tab: chrome.tabs.Tab | undefined, activity: Activity) {
    // Nothing in the lifecycle waits on the user becoming idle, so only an active report matters.
    if (activity === Activity.Active && tab?.id != null) {
      this.lifecycles.interact(tab.id);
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
   * Reports that a frame's scripts have finished injecting. The frame is sent its tab's enabled set
   * now, and again whenever that set changes. A frame in a recently removed tab is sent no enabled set. Call it
   * once for each injection.
   *
   * @param arrivedWithLoad - Whether the scripts arrived with the document's load, rather than
   * arriving again in a document that had already loaded. Only then is the frame's navigation
   * sensor sent a load verification, so a re-injection reports no load.
   */
  startMonitoringFrame(tab: chrome.tabs.Tab, frameId: number, arrivedWithLoad: boolean) {
    this.frameInjected$.next({ tab, frameId });
    if (arrivedWithLoad) {
      this.sendToFrame({ tab, frameId }, { command: MonitoringCommand.LoadVerified });
    }
    return Promise.resolve();
  }

  /**
   * Reports that the autofill scripts are about to be injected into every frame anew. The scripts
   * in place are replaced, so the service forgets every frame and disconnects every port. It sends
   * no command. A frame injected afterwards is sent its tab's enabled set. Call it before
   * re-injecting the scripts into open tabs.
   */
  scriptsReloading() {
    this.scriptsReloading$.next();
  }

  /**
   * The signals that drive the tab lifecycles: the browser's tab and window events, the frames whose
   * scripts finished injecting, a way to read the browser's windows, and whether any account is
   * signed in.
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
      frameInjected$: this.frameInjected$.pipe(
        map(({ tab }) => tab.id),
        filter((tabId): tabId is number => tabId !== undefined),
      ),
      getWindows: () => BrowserApi.getWindows(),
      onReconcileError: (error) =>
        this.logService.warning(`Autofill could not read the browser's windows: ${error}`),
      onRecentRemovalEvicted: this.warnOfRecentRemovalEvicted("tab signal reducer"),
    };
  }

  /**
   * Whether the navigation sensor may be enabled: the active account's autofill-on-page-load
   * setting, and `false` while there is no active account. The setting is read from the active
   * account's state, which waits indefinitely when there is none.
   */
  private navigationEnabled$(): Observable<boolean> {
    return this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.autofillSettingsService.autofillOnPageLoad$ : of(false),
      ),
      distinctUntilChanged(),
    );
  }

  /**
   * Warns that `owner` forgot a removed tab while a late signal for it could still arrive, which
   * could let that signal act on a tab that is gone. The warning names no page.
   */
  private warnOfRecentRemovalEvicted(owner: string): RecentRemovalEvicted {
    return (tabId, ageMs) =>
      this.logService.warning(
        `Autofill's ${owner} forgot removed tab ${tabId} ${ageMs}ms after its removal.`,
      );
  }

  /** Sends a message to one frame without waiting for a reply. */
  private sendToFrame({ tab, frameId }: FrameRef, message: MonitorMessage | LoadVerifiedMessage) {
    BrowserApi.tabSendMessage(tab, message, frameId !== undefined ? { frameId } : undefined).catch(
      (error) => this.logService.error(error),
    );
  }
}
