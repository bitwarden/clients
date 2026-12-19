import {
  combineLatest,
  concatMap,
  debounce,
  filter,
  firstValueFrom,
  map,
  switchMap,
  take,
  takeUntil,
  timer,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { BrowserApi } from "../../platform/browser/browser-api";
import type { ResolvedTransitionReport } from "../lifecycle/transition-buffer";
import type AutofillField from "../models/autofill-field";
import { retryWithBackoff } from "../rx";
import {
  AutofillLifecycleService,
  AutomationWorkflow,
} from "../services/abstractions/autofill-lifecycle.service";
import { AutofillService, PageDetail } from "../services/abstractions/autofill.service";
import { FillCipherPolicy } from "../services/abstractions/fill-cipher-policy";
import type { AutoFillOptions, IdentifiedTab } from "../types";
import { AutofillTriageResponse } from "../types/autofill-triage";
import { isIdentifiedTab } from "../utils";
import {
  anyCancellation,
  CancellationToken,
  cancellationToken,
  NEVER_CANCEL,
} from "../utils/cancellation";

import { AutofillOrchestrator } from "./abstractions";
import { browserFill } from "./fill-browser";
import { FillLeases, frameScope, tabScope, type LeaseScope } from "./lease";
import type { FillResult } from "./types";
import { AUTOFILL_CANCELLED, AUTOFILL_DENIED, omitProtectedOptions } from "./utils";
import {
  defaultFillTimings,
  FillPlans,
  FillRequestKind,
  fillWorkflow,
  type FillBrowser,
  type FillOptions,
  type FillPlan,
  type FillRequest,
  type FillRequestOf,
  type FillServices,
  type FillTimings,
} from "./workflow";

/** What every request that names a tab carries: the account, the tab, and its top frame. */
type RequestedTabBase = Pick<
  FillRequestOf<typeof FillRequestKind.Tab>,
  "userId" | "tab" | "topFrame"
>;

/** The tab and frame a fill is aimed at, and whether a transition report named them. */
type FillTarget = Readonly<{ tabId: number; frameId: number | undefined; reported: boolean }>;

/** The warning for a request that names a tab the browser has not identified. */
const TAB_WITHOUT_ID = "Autofill dropped a fill request: its tab has no id.";

/**
 * The plan of the fill the user commands for each cipher type. A command for a type absent here is
 * dropped.
 */
const CIPHER_TYPE_PLANS: Readonly<Partial<Record<CipherType, "loginType" | "card" | "identity">>> =
  Object.freeze({
    [CipherType.Login]: "loginType",
    [CipherType.Card]: "card",
    [CipherType.Identity]: "identity",
  });

/**
 * The lease scope of a fill. A reported fill's frame is the reporting frame, and the top frame when
 * the report names none. A fill of a tab the request names covers the frame the request names, and
 * every frame of the tab when it names none.
 */
function scopeOf({ tabId, frameId, reported }: FillTarget): LeaseScope {
  if (reported) {
    return frameScope(tabId, frameId ?? 0);
  }
  return frameId === undefined ? tabScope(tabId) : frameScope(tabId, frameId);
}

/**
 * Default implementation of {@link AutofillOrchestrator}. See `orchestration/design.md` for the
 * invariants it upholds.
 *
 * Each entry point runs its plan's fill workflow (`workflow/model.md`) under a fill lease
 * (`lease/model.md`). A collect takes a shared lease, and waits for its tab to monitor. An entry
 * point asks for its lease when it is called, so requests arrive at the lease in the order their
 * entry points were called.
 */
export class DefaultAutofillOrchestrator implements AutofillOrchestrator {
  /** Orders the fills and collects that touch a tab. */
  private readonly leases = new FillLeases();

  /** The workflow of each plan, built once. */
  private readonly workflows;

  constructor(
    private lifecycleService: AutofillLifecycleService,
    private autofillService: AutofillService,
    fillCipherPolicy: FillCipherPolicy,
    private autofillSettingsService: AutofillSettingsServiceAbstraction,
    private accountService: AccountService,
    private authService: AuthService,
    platformUtilsService: PlatformUtilsService,
    updateOverlayCiphers: () => Promise<void>,
    private logService: LogService,
    /** The tuned timings of a fill: the slow-render wait, and a tab-wide collect's settle time. */
    private timings: FillTimings = defaultFillTimings,
    /** Injected wall-clock source (epoch ms), overridable so time-dependent selection is testable. */
    now: () => number = () => Date.now(),
    /** The browser, as a fill reads it. */
    private browser: FillBrowser = browserFill,
  ) {
    const services: FillServices = {
      browser,
      monitoring$: (tabId) => lifecycleService.monitoring$(tabId),
      accountService,
      authService,
      autofillService,
      fillCipherPolicy,
      logService,
      platformUtilsService,
      updateOverlayCiphers,
      now,
    };
    this.workflows = {
      eager: fillWorkflow(FillPlans.eager, services, timings),
      command: fillWorkflow(FillPlans.command, services, timings),
      loginType: fillWorkflow(FillPlans.loginType, services, timings),
      card: fillWorkflow(FillPlans.card, services, timings),
      identity: fillWorkflow(FillPlans.identity, services, timings),
      autoSubmit: fillWorkflow(FillPlans.autoSubmit, services, timings),
      contextMenu: fillWorkflow(FillPlans.contextMenu, services, timings),
      popup: fillWorkflow(FillPlans.popup, services, timings),
      inlineMenu: fillWorkflow(FillPlans.inlineMenu, services, timings),
      unsavedCipher: fillWorkflow(FillPlans.unsavedCipher, services, timings),
    };
  }

  init() {
    // Eager fills are gated when their transition resolves, because only the consumer knows when a
    // report is used. The gate is serial, so reports reach the lease in the order they resolved.
    this.lifecycleService.pageTransitionResolved$
      .pipe(
        concatMap((report) =>
          // Each report waits for each signal, so a report that wakes a stopped service worker is
          // judged rather than dropped.
          combineLatest([
            this.autofillSettingsService.autofillOnPageLoad$,
            this.accountService.activeAccount$.pipe(getOptionalUserId),
            this.authService.authStatusFor$(report.userId),
          ]).pipe(
            take(1),
            filter(
              ([autofillOnPageLoad, activeUserId, status]) =>
                autofillOnPageLoad &&
                report.userId === activeUserId &&
                status === AuthenticationStatus.Unlocked,
            ),
            map(() => report),
          ),
        ),
        retryWithBackoff(this.logService, "Eager fill gate"),
      )
      .subscribe((report) => this.inBackground(this.fillEager(report)));

    // The auto-submit-login workflow reports each step as a fact; each step is one fill that
    // submits.
    this.lifecycleService.automatedLoginStepReady$
      .pipe(filter((signal) => signal.workflow === AutomationWorkflow.autoSubmitLogin))
      .subscribe((signal) =>
        this.inBackground(this.fillAutoSubmitStep(signal.tab, signal.frameId)),
      );
  }

  autofillActiveTabFromCommand(
    tab: chrome.tabs.Tab,
    cancellation: CancellationToken = NEVER_CANCEL,
  ) {
    if (!isIdentifiedTab(tab)) {
      // A fill with no tab id cannot be targeted or leased. No result reaches the caller.
      this.logService.warning(TAB_WITHOUT_ID);
      return;
    }
    // The user acted, so the tab is reported whether or not the lease lets the fill run.
    this.lifecycleService.reportCommand(tab);
    this.inBackground(
      this.fillTab(tab, undefined, FillPlans.command, cancellation, (base, token) =>
        this.workflows.command({ ...base, kind: FillRequestKind.Tab }, token),
      ),
    );
  }

  autofillActiveTabForCipherType(
    tab: chrome.tabs.Tab,
    cipherType: CipherType,
    cancellation: CancellationToken = NEVER_CANCEL,
  ) {
    const plan = CIPHER_TYPE_PLANS[cipherType];
    // No result reaches the caller, so a request that is dropped is logged.
    if (plan == null) {
      this.logService.warning(
        "Autofill dropped a command for a cipher type that no command fills.",
      );
      return;
    }
    if (!isIdentifiedTab(tab)) {
      this.logService.warning(TAB_WITHOUT_ID);
      return;
    }
    this.lifecycleService.reportCommand(tab);
    this.inBackground(
      this.fillTab(tab, undefined, FillPlans[plan], cancellation, (base, token) =>
        this.workflows[plan]({ ...base, kind: FillRequestKind.Tab }, token),
      ),
    );
  }

  // FIXME: No caller passes a token, so a collect of a tab that never monitors waits until the tab
  // is removed or the session ends, and later fills on its scope wait behind it. Bound the external
  // callers' collects. This collect also duplicates the read phase's collect and monitoring wait,
  // and settles a single frame's answer where the read does not; share one helper.
  async collectPageDetails(
    tab: chrome.tabs.Tab,
    frameId?: number,
    cancellation: CancellationToken = NEVER_CANCEL,
  ): Promise<PageDetail[]> {
    if (!isIdentifiedTab(tab)) {
      return [];
    }
    const tabId = tab.id;
    using ended = this.lifecycleEnd(tabId, frameId, cancellation);
    const scope = frameId === undefined ? tabScope(tabId) : frameScope(tabId, frameId);
    // Awaited, so the lifecycle's wiring lasts until the request completes.
    return await this.leases.collect<PageDetail[]>(
      { scope, cancellation: ended.cancellation },
      async (token) => {
        if (!(await this.untilMonitoring(tabId, token))) {
          return [];
        }
        // A tab's frames, or the frame named, answer independently; their answers settle into one.
        return firstValueFrom(
          this.autofillService.collectPageDetailsFromTab$(tab, frameId).pipe(
            debounce(() =>
              this.timings.collectSettleMs$.pipe(
                take(1),
                switchMap((settleMs) => timer(settleMs)),
              ),
            ),
            take(1),
            takeUntil(token.cancelled$),
          ),
          { defaultValue: [] },
        );
      },
      [],
    );
  }

  async collectAutofillTriage(
    tabId: number,
    frameId?: number,
    cancellation: CancellationToken = NEVER_CANCEL,
  ): Promise<AutofillTriageResponse | undefined> {
    using ended = this.lifecycleEnd(tabId, frameId, cancellation);
    const scope = frameId === undefined ? tabScope(tabId) : frameScope(tabId, frameId);
    // Awaited, so the lifecycle's wiring lasts until the request completes.
    return await this.leases.collect(
      { scope, cancellation: ended.cancellation },
      async (token) =>
        (await this.untilMonitoring(tabId, token)) ? this.sendTriage(tabId, frameId) : undefined,
      undefined,
    );
  }

  async fillUnsavedCipher(
    options: AutoFillOptions,
    cancellation: CancellationToken = NEVER_CANCEL,
  ): Promise<FillResult> {
    const { tab, cipher, pageDetails } = options;
    if (!isIdentifiedTab(tab)) {
      return AUTOFILL_DENIED;
    }
    // A fill cancelled before it starts does no work, and is not reported.
    if (cancellation.cancelled) {
      return AUTOFILL_CANCELLED;
    }
    this.lifecycleService.reportCommand(tab);
    const fillOptions = omitProtectedOptions(options);
    return this.fillTab(tab, undefined, FillPlans.unsavedCipher, cancellation, (base, token) =>
      this.workflows.unsavedCipher(
        { ...base, kind: FillRequestKind.Page, cipher, pageDetails, options: fillOptions },
        token,
      ),
    );
  }

  async fillInlineMenuCipher(
    tab: chrome.tabs.Tab,
    cipher: CipherView,
    options?: FillOptions,
    fields?: (field: AutofillField) => boolean,
    cancellation: CancellationToken = NEVER_CANCEL,
  ): Promise<FillResult> {
    if (!isIdentifiedTab(tab)) {
      return AUTOFILL_DENIED;
    }
    // A fill cancelled before it starts does no work, and is not reported.
    if (cancellation.cancelled) {
      return AUTOFILL_CANCELLED;
    }
    this.lifecycleService.reportCommand(tab);
    const fillOptions = omitProtectedOptions(options);
    return this.fillTab(tab, undefined, FillPlans.inlineMenu, cancellation, (base, token) =>
      this.workflows.inlineMenu(
        { ...base, kind: FillRequestKind.Cipher, cipher, options: fillOptions, fields },
        token,
      ),
    );
  }

  async autofillTabWithCipher(
    tab: chrome.tabs.Tab,
    cipher: CipherView,
    options?: FillOptions,
    cancellation: CancellationToken = NEVER_CANCEL,
  ): Promise<FillResult> {
    if (!isIdentifiedTab(tab)) {
      return AUTOFILL_DENIED;
    }
    // A fill cancelled before it starts does no work, and is not reported.
    if (cancellation.cancelled) {
      return AUTOFILL_CANCELLED;
    }
    this.lifecycleService.reportCommand(tab);
    const fillOptions = omitProtectedOptions(options);
    return this.fillTab(tab, undefined, FillPlans.contextMenu, cancellation, (base, token) =>
      this.workflows.contextMenu(
        { ...base, kind: FillRequestKind.Cipher, cipher, options: fillOptions },
        token,
      ),
    );
  }

  async unsafeAutofillTabWithCipher(
    tab: chrome.tabs.Tab,
    cipher: CipherView,
    options?: FillOptions,
    cancellation: CancellationToken = NEVER_CANCEL,
  ): Promise<FillResult> {
    if (!isIdentifiedTab(tab)) {
      return AUTOFILL_DENIED;
    }
    // A fill cancelled before it starts does no work, and is not reported.
    if (cancellation.cancelled) {
      return AUTOFILL_CANCELLED;
    }
    this.lifecycleService.reportCommand(tab);
    // The popup's plan alone opts out of the active-tab check.
    const fillOptions = omitProtectedOptions(options);
    return this.fillTab(tab, undefined, FillPlans.popup, cancellation, (base, token) =>
      this.workflows.popup(
        { ...base, kind: FillRequestKind.Cipher, cipher, options: fillOptions },
        token,
      ),
    );
  }

  /**
   * One step of the auto-submit workflow: a fill of the reporting frame that submits. The end of the
   * frame's lifecycle cancels it. A step that arrives while another holds its frame is cancelled
   * before it starts (`lease/model.md`); spacing the steps is the auto-submit workflow's concern.
   *
   * @param tab The tab whose frame is running the auto-submit workflow
   * @param frameId The frame that reported the step; every frame of the tab when absent
   */
  private fillAutoSubmitStep(tab: chrome.tabs.Tab, frameId?: number): Promise<FillResult> {
    if (!isIdentifiedTab(tab)) {
      // No result reaches anyone, so the step is logged.
      this.logService.warning(TAB_WITHOUT_ID);
      return Promise.resolve(AUTOFILL_DENIED);
    }
    // autosubmit is a reportable policy-driven fill
    this.lifecycleService.reportCommand(tab);
    return this.fillTab(tab, frameId, FillPlans.autoSubmit, NEVER_CANCEL, (base, token) =>
      this.workflows.autoSubmit({ ...base, kind: FillRequestKind.Tab, frameId }, token),
    );
  }

  /**
   * An eager fill of the frame that reported a transition. The report's token cancels it (see
   * `ResolvedTransitionReport.cancellation`), and any user or policy fill of its tab preempts it.
   */
  private fillEager(report: ResolvedTransitionReport): Promise<FillResult> {
    const request: FillRequest = {
      kind: FillRequestKind.Reported,
      userId: report.userId,
      report: {
        tabId: report.tabId,
        frameId: report.frameId,
        documentId: report.documentId,
        expiresAt: report.expiresAt,
        url: report.url,
      },
    };
    const target = { tabId: report.tabId, frameId: report.frameId, reported: true };
    return this.fill(target, FillPlans.eager, report.cancellation, (token) =>
      this.workflows.eager(request, token),
    );
  }

  /**
   * A fill of a tab the request names. The tab's top frame and the active account are read at once,
   * before anything is awaited, so the document and the account are the ones the request was made
   * for. A fill requested while no account is active is denied. The workflow verifies that the
   * account is still active and unlocked.
   *
   * @param frameId The frame the fill reads and fills; every frame of the tab when absent
   * @param plan The fill's plan, whose target source ranks the fill
   * @param run Runs the plan's workflow on the request built from `base`
   */
  private fillTab(
    tab: IdentifiedTab,
    frameId: number | undefined,
    plan: Pick<FillPlan, "target">,
    cancellation: CancellationToken,
    run: (base: RequestedTabBase, token: CancellationToken) => Promise<FillResult>,
  ): Promise<FillResult> {
    const topFrame = this.browser.frame(tab.id, 0);
    // The account is the one active when the fill is requested, as the document is. A fill that
    // carries a cipher carries the requesting account's cipher.
    const account = this.activeUserId();
    const target = { tabId: tab.id, frameId, reported: false };
    return this.fill(target, plan, cancellation, async (token) => {
      const userId = await account;
      if (userId == null) {
        return AUTOFILL_DENIED;
      }
      return run({ userId, tab, topFrame }, token);
    });
  }

  /**
   * Runs a fill's work under an exclusive lease on its target's scope, ranked by its plan's target
   * source. The end of the target's lifecycle is composed into the caller's token.
   */
  private async fill(
    target: FillTarget,
    plan: Pick<FillPlan, "target">,
    cancellation: CancellationToken,
    work: (token: CancellationToken) => Promise<FillResult>,
  ): Promise<FillResult> {
    using ended = this.lifecycleEnd(target.tabId, target.frameId, cancellation);
    // Awaited, so the lifecycle's wiring lasts until the request completes.
    return await this.leases.fill(
      { scope: scopeOf(target), source: plan.target.source, cancellation: ended.cancellation },
      work,
    );
  }

  /** Runs a fill that no caller awaits. Its rejection is logged. */
  private inBackground(fill: Promise<unknown>): void {
    fill.catch((error: unknown) => this.logService.error(error));
  }

  /**
   * Waits until fill targeting is in the tab's enabled set. Resolves `false` when the token is
   * cancelled first, or when the monitoring stream completes first, because the lifecycle service
   * was disposed. The end of the tab reaches the wait through the token.
   */
  private untilMonitoring(tabId: number, token: CancellationToken): Promise<boolean> {
    return firstValueFrom(
      this.lifecycleService.monitoring$(tabId).pipe(
        filter((monitoring) => monitoring),
        map(() => true),
        takeUntil(token.cancelled$),
      ),
      { defaultValue: false },
    );
  }

  /** Asks a tab, or one of its frames, for its autofill triage. */
  private sendTriage(tabId: number, frameId?: number): Promise<AutofillTriageResponse | undefined> {
    return new Promise<AutofillTriageResponse | undefined>((resolve) => {
      BrowserApi.sendTabsMessage<AutofillTriageResponse>(
        tabId,
        { command: "collectAutofillTriage" },
        frameId !== undefined ? { frameId } : undefined,
        (response) => {
          // A tab with no autofill receiver rejects via lastError; treat it as "no analysis".
          if (chrome.runtime.lastError) {
            resolve(undefined);
            return;
          }
          resolve(response ?? undefined);
        },
      );
    });
  }

  private activeUserId(): Promise<UserId | null> {
    return firstValueFrom(this.accountService.activeAccount$.pipe(getOptionalUserId));
  }

  /** Composes a token with the end of the lifecycle of the frame a request is aimed at. */
  private lifecycleEnd(
    tabId: number,
    frameId: number | undefined,
    cancellation: CancellationToken,
  ): { cancellation: CancellationToken } & Disposable {
    const { cancel, token } = cancellationToken();
    const wiring = this.lifecycleService.lifecycleEnded$(tabId, frameId).subscribe(cancel);
    return {
      cancellation: anyCancellation(cancellation, token),
      [Symbol.dispose]: () => wiring.unsubscribe(),
    };
  }
}
