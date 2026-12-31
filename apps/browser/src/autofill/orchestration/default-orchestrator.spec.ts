import { mock, MockProxy } from "jest-mock-extended";
import {
  BehaviorSubject,
  defer,
  EMPTY,
  filter,
  map,
  Observable,
  of,
  ReplaySubject,
  Subject,
  take,
  throwError,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { BrowserApi } from "../../platform/browser/browser-api";
import { AutofillOutcome } from "../enums/autofill-outcome.enum";
import type { ResolvedTransitionReport } from "../lifecycle/transition-buffer";
import {
  AutomatedLoginStepReady,
  AutomationWorkflow,
  AutofillLifecycleService,
  PageTransitionResolved,
} from "../services/abstractions/autofill-lifecycle.service";
import { AutofillService, PageDetail } from "../services/abstractions/autofill.service";
import { FillCipherPolicy } from "../services/abstractions/fill-cipher-policy";
import {
  createAutofillFieldMock,
  createAutofillPageDetailsMock,
  createChromeTabMock,
  createPageDetailMock,
} from "../spec/autofill-mocks";
import { CancellationSource, CancellationToken, cancellationToken } from "../utils/cancellation";

import { DefaultAutofillOrchestrator } from "./default-orchestrator";
import type { FillResult } from "./types";
import type { FillBrowser, FillOptions } from "./workflow";

const NOW = 1_700_000_000_000;
const USER = "user-1" as UserId;
const OTHER_USER = "user-2" as UserId;
const URL = "https://example.com/login";
const DOCUMENT = "document-1";
/** How long a tab's frames' answers take to settle, as the tests tune it. */
const SETTLE_MS = 50;
/** How long an absent eager fill waits before it is re-attempted, as the tests tune it. */
const SLOW_RENDER_MS = 1500;

/** A promise whose resolution the test controls, so it can hold a step in flight. */
function deferred<T = FillResult>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** A token that is already cancelled. */
function cancelled(): CancellationToken {
  const source = cancellationToken();
  source.cancel();
  return source.token;
}

describe("DefaultAutofillOrchestrator", () => {
  let orchestrator: DefaultAutofillOrchestrator;
  let lifecycleService: MockProxy<AutofillLifecycleService>;
  let autofillService: MockProxy<AutofillService>;
  let fillCipherPolicy: MockProxy<FillCipherPolicy>;
  let settingsService: MockProxy<AutofillSettingsServiceAbstraction>;
  let accountService: MockProxy<AccountService>;
  let authService: MockProxy<AuthService>;
  let logService: MockProxy<LogService>;
  let browser: { tab: jest.Mock; frame: jest.Mock; activeTab: jest.Mock };

  let pageTransitionResolved$: Subject<PageTransitionResolved>;
  let automatedLoginStepReady$: Subject<AutomatedLoginStepReady>;
  let autofillOnPageLoad$: BehaviorSubject<boolean>;
  let activeAccount$: BehaviorSubject<{ id: UserId } | null>;
  /** The status of every account. */
  let status$: Observable<AuthenticationStatus>;
  /** What completes lifecycles: the requests aimed at one frame, or at a tab. */
  let completions$: Subject<{ tabId: number; frameId: number | undefined }>;
  /** Whether each tab is in a monitoring state. Every tab monitors unless a test says otherwise. */
  let monitoring: Map<number, BehaviorSubject<boolean>>;

  const tab = (id = 1) => createChromeTabMock({ id, url: URL });
  const noIdTab = () => createChromeTabMock({ id: undefined, url: URL });
  const login = (overrides: Partial<CipherView> = {}) =>
    ({
      id: "login",
      type: CipherType.Login,
      reprompt: CipherRepromptType.None,
      login: {},
      ...overrides,
    }) as unknown as CipherView;
  const pageOf = (tabId: number, frameId: number): PageDetail =>
    createPageDetailMock({ frameId, tab: tab(tabId), details: createAutofillPageDetailsMock() });

  const settle = () => jest.advanceTimersByTimeAsync(0);
  /** Lets every fill and collect in flight finish, short of a slow-render re-attempt. */
  const drain = () => jest.advanceTimersByTimeAsync(SETTLE_MS + 1);
  const monitoringOf = (tabId: number) => {
    const state = monitoring.get(tabId) ?? new BehaviorSubject(true);
    monitoring.set(tabId, state);
    return state;
  };
  const completeLifecycle = (tabId: number, frameId: number | undefined) =>
    completions$.next({ tabId, frameId });
  /** Every frame holds another document from now on, as after a navigation. */
  const navigate = () => browser.frame.mockResolvedValue({ documentId: "navigated" });
  const collectCalls = () => autofillService.collectPageDetailsFromTab$.mock.calls.length;
  const filled = () => autofillService.doAutoFill.mock.calls[0][0];
  /** Holds the next commit until the test releases it. */
  const holdCommit = () => {
    const commit = deferred();
    autofillService.doAutoFill.mockReturnValueOnce(commit.promise);
    return () => commit.resolve({ outcome: AutofillOutcome.Filled });
  };

  let latestReport: CancellationSource;
  const report = (overrides: Partial<ResolvedTransitionReport> = {}) => {
    latestReport = cancellationToken();
    pageTransitionResolved$.next({
      userId: USER,
      tabId: 1,
      frameId: 3,
      documentId: DOCUMENT,
      url: URL,
      expiresAt: NOW + 60_000,
      cancellation: latestReport.token,
      ...overrides,
    });
  };
  const autoSubmitStep = (frameId: number | undefined) =>
    automatedLoginStepReady$.next({
      tab: tab(),
      tabId: 1,
      frameId,
      frameUrl: URL,
      workflow: AutomationWorkflow.autoSubmitLogin,
    });

  beforeEach(() => {
    jest.useFakeTimers();
    pageTransitionResolved$ = new Subject();
    automatedLoginStepReady$ = new Subject();
    autofillOnPageLoad$ = new BehaviorSubject(true);
    activeAccount$ = new BehaviorSubject<{ id: UserId } | null>({ id: USER });
    status$ = new BehaviorSubject(AuthenticationStatus.Unlocked);
    completions$ = new Subject();
    monitoring = new Map();

    lifecycleService = mock<AutofillLifecycleService>();
    (lifecycleService as any).pageTransitionResolved$ = pageTransitionResolved$;
    (lifecycleService as any).automatedLoginStepReady$ = automatedLoginStepReady$;
    lifecycleService.monitoring$.mockImplementation(monitoringOf);
    lifecycleService.lifecycleEnded$.mockImplementation((tabId, frameId) =>
      completions$.pipe(
        filter((scope) => scope.tabId === tabId && scope.frameId === frameId),
        take(1),
        map((): void => undefined),
      ),
    );

    autofillService = mock<AutofillService>();
    autofillService.collectPageDetailsFromTab$.mockImplementation((collected, frameId) =>
      of([pageOf(collected.id!, frameId ?? 0)]),
    );
    autofillService.doAutoFill.mockResolvedValue({ outcome: AutofillOutcome.Filled });
    autofillService.isPasswordRepromptRequired.mockResolvedValue(false);

    fillCipherPolicy = mock<FillCipherPolicy>();
    fillCipherPolicy.lastLaunchedForUrl.mockResolvedValue(undefined);
    fillCipherPolicy.lastUsedForUrl.mockResolvedValue(login());
    fillCipherPolicy.nextCipherForUrl.mockResolvedValue(login());
    fillCipherPolicy.nextCardCipher.mockResolvedValue(login({ type: CipherType.Card }));
    fillCipherPolicy.nextIdentityCipher.mockResolvedValue(login({ type: CipherType.Identity }));

    settingsService = mock<AutofillSettingsServiceAbstraction>();
    settingsService.autofillOnPageLoad$ = autofillOnPageLoad$;
    accountService = mock<AccountService>();
    (accountService as any).activeAccount$ = activeAccount$;
    authService = mock<AuthService>();
    authService.authStatusFor$.mockImplementation(() => status$);
    logService = mock<LogService>();
    browser = {
      tab: jest.fn(async (tabId: number) => tab(tabId)),
      frame: jest.fn(async () => ({ documentId: DOCUMENT })),
      activeTab: jest.fn(async () => tab(1)),
    };
    jest
      .spyOn(BrowserApi, "sendTabsMessage")
      .mockImplementation(((_tabId: number, _message: any, _options: any, cb: any) =>
        cb(undefined)) as any);

    orchestrator = new DefaultAutofillOrchestrator(
      lifecycleService,
      autofillService,
      fillCipherPolicy,
      settingsService,
      accountService,
      authService,
      mock<PlatformUtilsService>(),
      jest.fn().mockResolvedValue(undefined),
      logService,
      { slowRenderMs$: of(SLOW_RENDER_MS), collectSettleMs$: of(SETTLE_MS) },
      () => NOW,
      browser as FillBrowser,
    );
    orchestrator.init();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  // Each entry point runs its own plan. Each test shows the evidence that tells its plan apart; the
  // plan and phase specs own the rest of what a plan does.
  describe("each entry point runs its plan", () => {
    it("runs the eager plan for a resolved transition: its frame, the eager login, empty fields only", async () => {
      report();
      await drain();

      expect(autofillService.collectPageDetailsFromTab$).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1 }),
        3,
      );
      expect(fillCipherPolicy.lastUsedForUrl).toHaveBeenCalledWith(URL, USER, true);
      expect(filled()).toEqual(expect.objectContaining({ onlyEmptyFields: true }));
    });

    it("runs the command plan for the keyboard shortcut: every frame, the next login", async () => {
      orchestrator.autofillActiveTabFromCommand(tab());
      await drain();

      expect(autofillService.collectPageDetailsFromTab$).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1 }),
        undefined,
      );
      expect(fillCipherPolicy.nextCipherForUrl).toHaveBeenCalledWith(URL, USER);
      expect(filled()).toEqual(expect.objectContaining({ fillNewPassword: true }));
    });

    it.each<[CipherType, "nextCipherForUrl" | "nextCardCipher" | "nextIdentityCipher"]>([
      [CipherType.Login, "nextCipherForUrl"],
      [CipherType.Card, "nextCardCipher"],
      [CipherType.Identity, "nextIdentityCipher"],
    ])("runs the plan of cipher type %s, which selects with %s", async (type, selector) => {
      orchestrator.autofillActiveTabForCipherType(tab(), type);
      await drain();

      expect(fillCipherPolicy[selector]).toHaveBeenCalled();
      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(1);
    });

    it("drops a command for a cipher type that does not fill by command, with a warning", async () => {
      orchestrator.autofillActiveTabForCipherType(tab(), CipherType.SecureNote);
      await drain();

      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
      expect(lifecycleService.reportCommand).not.toHaveBeenCalled();
      expect(logService.warning).toHaveBeenCalledTimes(1);
    });

    it("runs the auto-submit plan for a step: its frame, and a submit", async () => {
      autoSubmitStep(3);
      await drain();

      expect(autofillService.collectPageDetailsFromTab$).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1 }),
        3,
      );
      expect(filled()).toEqual(expect.objectContaining({ autoSubmitLogin: true }));
    });

    it("runs the context menu's plan, which fills the cipher it was given", async () => {
      const cipher = login({ id: "chosen" });

      const result = orchestrator.autofillTabWithCipher(tab(), cipher);
      await drain();

      await expect(result).resolves.toEqual({ outcome: AutofillOutcome.Filled });
      expect(filled()).toEqual(expect.objectContaining({ cipher }));
    });

    it("runs the popup's plan, which alone fills a tab that is not the active tab", async () => {
      browser.activeTab.mockResolvedValue(tab(2));

      const popup = orchestrator.unsafeAutofillTabWithCipher(tab(), login());
      await drain();
      const contextMenu = orchestrator.autofillTabWithCipher(tab(), login());
      await drain();

      await expect(popup).resolves.toEqual({ outcome: AutofillOutcome.Filled });
      await expect(contextMenu).resolves.toEqual({ outcome: AutofillOutcome.Denied });
    });

    it("runs the inline menu's plan, which collects every frame of the tab", async () => {
      const result = orchestrator.fillInlineMenuCipher(tab(), login());
      await drain();

      await expect(result).resolves.toEqual({ outcome: AutofillOutcome.Filled });
      expect(autofillService.collectPageDetailsFromTab$).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1 }),
        undefined,
      );
    });

    it("runs the requested page's plan for fillUnsavedCipher, which fills the page it was given and collects nothing", async () => {
      const page = [pageOf(1, 0)];

      const result = orchestrator.fillUnsavedCipher({
        tab: tab(),
        cipher: login(),
        pageDetails: page,
      });
      await drain();

      await expect(result).resolves.toEqual({ outcome: AutofillOutcome.Filled });
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
      expect(filled()).toEqual(expect.objectContaining({ pageDetails: page }));
    });

    it("builds its workflows with the timings it was given", async () => {
      autofillService.collectPageDetailsFromTab$.mockReturnValue(of([]));
      report();
      await settle();

      await jest.advanceTimersByTimeAsync(SLOW_RENDER_MS - 1);
      expect(collectCalls()).toBe(1);
      await jest.advanceTimersByTimeAsync(1);
      expect(collectCalls()).toBe(2);
    });
  });

  // Every lookup goes through the fill cipher policy. The keyboard shortcut rotation belongs to user
  // fills, so a fill Bitwarden starts neither reads it nor advances it.
  describe("cipher selection", () => {
    it("fills the next login in the URL's rotation for the keyboard shortcut, and advances it", async () => {
      const chosen = login({ id: "from-policy" });
      fillCipherPolicy.nextCipherForUrl.mockResolvedValue(chosen);

      orchestrator.autofillActiveTabFromCommand(tab());
      await drain();

      expect(filled()).toEqual(expect.objectContaining({ cipher: chosen }));
      expect(fillCipherPolicy.advanceRotation).toHaveBeenCalledWith(URL);
    });

    it.each<[string, () => void]>([
      ["a page-load fill", () => report()],
      ["an auto-submit step", () => autoSubmitStep(3)],
    ])("leaves the keyboard shortcut rotation alone for %s", async (_, act) => {
      act();
      await drain();

      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(1);
      expect(fillCipherPolicy.nextCipherForUrl).not.toHaveBeenCalled();
      expect(fillCipherPolicy.advanceRotation).not.toHaveBeenCalled();
    });

    it("leaves the keyboard shortcut rotation alone when an auto-submit step's login requires a reprompt", async () => {
      autofillService.isPasswordRepromptRequired.mockResolvedValue(true);

      autoSubmitStep(3);
      await drain();

      expect(autofillService.isPasswordRepromptRequired).toHaveBeenCalled();
      expect(autofillService.doAutoFill).not.toHaveBeenCalled();
      expect(fillCipherPolicy.advanceRotation).not.toHaveBeenCalled();
    });
  });

  // `reportCommand` reports that the user or a policy instructed a fill. It runs when either acts,
  // whatever the lease decides. The keyboard entry points report though their caller's token is
  // already cancelled, because the keypress happened; the entry points that name a cipher then do
  // no work at all.
  describe("reporting a command", () => {
    it.each<[string, (token?: CancellationToken) => unknown, boolean, boolean]>([
      ["an auto-submit step", () => autoSubmitStep(3), true, true],
      [
        "the keyboard shortcut",
        (token) => orchestrator.autofillActiveTabFromCommand(tab(), token),
        true,
        true,
      ],
      [
        "a cipher-type command",
        (token) => orchestrator.autofillActiveTabForCipherType(tab(), CipherType.Card, token),
        true,
        true,
      ],
      [
        "the context menu",
        (token) => orchestrator.autofillTabWithCipher(tab(), login(), {}, token),
        true,
        false,
      ],
      [
        "the popup",
        (token) => orchestrator.unsafeAutofillTabWithCipher(tab(), login(), {}, token),
        true,
        false,
      ],
      [
        "the inline menu",
        (token) => orchestrator.fillInlineMenuCipher(tab(), login(), {}, undefined, token),
        true,
        false,
      ],
      [
        "an unsaved cipher",
        (token) =>
          orchestrator.fillUnsavedCipher({ tab: tab(), cipher: login(), pageDetails: [] }, token),
        true,
        false,
      ],
    ])(
      "for %s: %p; when its token is already cancelled: %p",
      async (_, act, reports, whenCancelled) => {
        act();
        await drain();
        expect(lifecycleService.reportCommand).toHaveBeenCalledTimes(reports ? 1 : 0);
        lifecycleService.reportCommand.mockClear();

        act(cancelled());
        await drain();
        expect(lifecycleService.reportCommand).toHaveBeenCalledTimes(whenCancelled ? 1 : 0);
      },
    );

    it("reports a fill that the lease cancels before it starts", async () => {
      const release = holdCommit();
      void orchestrator.autofillTabWithCipher(tab(), login());
      await drain();

      const second = orchestrator.autofillTabWithCipher(tab(), login());
      release();

      await expect(second).resolves.toEqual({ outcome: AutofillOutcome.Cancelled });
      expect(lifecycleService.reportCommand).toHaveBeenCalledTimes(2);
    });

    // An entry point that returns nothing has no result to report a dropped request with, so it
    // logs a warning. One that returns a result reports it as denied.
    it.each<[string, () => unknown, boolean]>([
      ["the keyboard shortcut", () => orchestrator.autofillActiveTabFromCommand(noIdTab()), true],
      [
        "a cipher-type command",
        () => orchestrator.autofillActiveTabForCipherType(noIdTab(), CipherType.Card),
        true,
      ],
      [
        "an auto-submit step",
        () =>
          automatedLoginStepReady$.next({
            tab: noIdTab(),
            tabId: 1,
            frameId: 3,
            frameUrl: URL,
            workflow: AutomationWorkflow.autoSubmitLogin,
          }),
        true,
      ],
      ["the context menu", () => orchestrator.autofillTabWithCipher(noIdTab(), login()), false],
      ["the popup", () => orchestrator.unsafeAutofillTabWithCipher(noIdTab(), login()), false],
      ["the inline menu", () => orchestrator.fillInlineMenuCipher(noIdTab(), login()), false],
      [
        "an unsaved cipher",
        () => orchestrator.fillUnsavedCipher({ tab: noIdTab(), cipher: login(), pageDetails: [] }),
        false,
      ],
    ])("drops a request from %s on a tab without an id; warns: %p", async (_, act, warns) => {
      const result = await act();
      await drain();

      expect(lifecycleService.reportCommand).not.toHaveBeenCalled();
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
      expect(logService.warning).toHaveBeenCalledTimes(warns ? 1 : 0);
      if (!warns) {
        expect(result).toEqual({ outcome: AutofillOutcome.Denied });
      }
    });
  });

  describe("the eager-fill gate", () => {
    it.each<[string, () => Partial<ResolvedTransitionReport>]>([
      [
        "autofill on page load is off",
        () => {
          autofillOnPageLoad$.next(false);
          return {};
        },
      ],
      ["the account that reported is not the active account", () => ({ userId: OTHER_USER })],
      [
        "no account is active",
        () => {
          activeAccount$.next(null);
          return {};
        },
      ],
      [
        "the reporting account's vault is locked",
        () => {
          status$ = of(AuthenticationStatus.Locked);
          return {};
        },
      ],
    ])("refuses a report when %s, before it asks for a lease or listens", async (_, arrange) => {
      report(arrange());
      await drain();

      expect(lifecycleService.lifecycleEnded$).not.toHaveBeenCalled();
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
    });

    it("judges a report by the first status it reads, so a later unlock does not admit it", async () => {
      const statuses = new ReplaySubject<AuthenticationStatus>(1);
      status$ = statuses;
      report();
      statuses.next(AuthenticationStatus.Locked);
      await drain();

      statuses.next(AuthenticationStatus.Unlocked);
      await drain();

      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
    });

    it("waits for a status that has not loaded, rather than dropping the report", async () => {
      // The report that wakes a stopped service worker resolves before account state has loaded.
      const statuses = new ReplaySubject<AuthenticationStatus>(1);
      status$ = statuses;
      report();
      await drain();
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();

      statuses.next(AuthenticationStatus.Unlocked);
      await drain();

      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(1);
    });

    it("hands reports to the lease in the order they resolved, though the first waited", async () => {
      const statuses = new ReplaySubject<AuthenticationStatus>(1);
      status$ = statuses;
      report({ tabId: 1 });
      report({ tabId: 2 });
      await drain();

      statuses.next(AuthenticationStatus.Unlocked);
      await drain();

      const collected = autofillService.collectPageDetailsFromTab$.mock.calls.map(([t]) => t.id);
      expect(collected).toEqual([1, 2]);
    });

    it("keeps gating after its signals fail", async () => {
      let subscriptions = 0;
      settingsService.autofillOnPageLoad$ = defer(() =>
        ++subscriptions === 1 ? throwError(() => new Error("settings unavailable")) : of(true),
      );
      report();
      await drain();
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(250);
      report();
      await drain();

      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(1);
    });
  });

  // The lease's spec owns how requests are ordered; these show the scope and source each entry point
  // gives the lease.
  describe("lease scope and source", () => {
    /** Starts a collect of the frame, or of the tab, and says whether it has collected. */
    const collectOf = (frameId?: number) => {
      autofillService.collectPageDetailsFromTab$.mockClear();
      void orchestrator.collectPageDetails(tab(), frameId);
      return () => collectCalls() > 0;
    };

    it.each<[string, () => void, number | undefined, boolean]>([
      ["an eager fill of frame 3 holds frame 3", () => report({ frameId: 3 }), 3, false],
      ["an eager fill of frame 3 leaves frame 0", () => report({ frameId: 3 }), 0, true],
      [
        "an eager fill that names no frame holds the top frame",
        () => report({ frameId: undefined }),
        0,
        false,
      ],
      [
        "an eager fill that names no frame leaves frame 3",
        () => report({ frameId: undefined }),
        3,
        true,
      ],
      ["an auto-submit step of frame 3 leaves frame 5", () => autoSubmitStep(3), 5, true],
      [
        "an auto-submit step that names no frame holds every frame",
        () => autoSubmitStep(undefined),
        5,
        false,
      ],
      [
        "a command holds every frame",
        () => orchestrator.autofillActiveTabFromCommand(tab()),
        5,
        false,
      ],
    ])("%s", async (_, start, frameId, collects) => {
      const release = holdCommit();
      start();
      await drain();

      const collected = collectOf(frameId);
      await drain();

      expect(collected()).toBe(collects);
      release();
    });

    it("lets a user's fill preempt an eager fill of its tab, which never commits", async () => {
      const selection = deferred<CipherView>();
      fillCipherPolicy.lastUsedForUrl.mockReturnValue(selection.promise);
      report();
      await drain();

      const result = orchestrator.fillInlineMenuCipher(tab(), login({ id: "chosen" }));
      selection.resolve(login());
      await drain();

      await expect(result).resolves.toEqual({ outcome: AutofillOutcome.Filled });
      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(1);
      expect(filled()).toEqual(
        expect.objectContaining({ cipher: expect.objectContaining({ id: "chosen" }) }),
      );
    });

    it("lets an auto-submit step preempt a user's fill of its tab", async () => {
      const selection = deferred<CipherView>();
      fillCipherPolicy.nextCipherForUrl.mockReturnValue(selection.promise);
      orchestrator.autofillActiveTabFromCommand(tab());
      await drain();

      autoSubmitStep(3);
      selection.resolve(login());
      await drain();

      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(1);
      expect(filled()).toEqual(expect.objectContaining({ autoSubmitLogin: true }));
    });

    it("cancels an eager fill that arrives while a user's fill of its tab runs", async () => {
      const release = holdCommit();
      void orchestrator.autofillTabWithCipher(tab(), login());
      await drain();

      report();
      release();
      await drain();

      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(1);
    });

    it("runs eager fills of two frames of a tab side by side", async () => {
      holdCommit();
      holdCommit();

      report({ frameId: 0 });
      report({ frameId: 3 });
      await drain();

      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(2);
    });

    it("runs two collects of a tab side by side", async () => {
      autofillService.collectPageDetailsFromTab$.mockReturnValue(new Subject());

      void orchestrator.collectPageDetails(tab());
      void orchestrator.collectPageDetails(tab());
      await drain();

      expect(collectCalls()).toBe(2);
    });

    it("holds a fill behind a collect that arrived first and waits for the tab to monitor", async () => {
      const answers = new Subject<PageDetail[]>();
      autofillService.collectPageDetailsFromTab$.mockReturnValueOnce(answers);
      monitoringOf(1).next(false);
      void orchestrator.collectPageDetails(tab());
      await drain();

      const result = orchestrator.autofillTabWithCipher(tab(), login());
      monitoringOf(1).next(true);
      await drain();
      // the collect runs, and the fill waits for it
      expect(collectCalls()).toBe(1);
      answers.next([pageOf(1, 0)]);
      await drain();
      await drain();

      await expect(result).resolves.toEqual({ outcome: AutofillOutcome.Filled });
      expect(collectCalls()).toBe(2);
    });

    it("holds a collect behind a fill of its tab that arrived first", async () => {
      const release = holdCommit();
      void orchestrator.autofillTabWithCipher(tab(), login());
      await drain();

      const collected = collectOf();
      await drain();
      expect(collected()).toBe(false);

      release();
      await drain();

      expect(collected()).toBe(true);
    });
  });

  describe("cancellation", () => {
    let caller: CancellationSource;
    beforeEach(() => (caller = cancellationToken()));

    it.each<[string, () => unknown, [number, number | undefined]]>([
      ["an eager fill, by its frame", () => report({ frameId: 3 }), [1, 3]],
      [
        "a command, by its tab",
        () => orchestrator.autofillActiveTabFromCommand(tab()),
        [1, undefined],
      ],
      ["an auto-submit step, by its frame", () => autoSubmitStep(3), [1, 3]],
      [
        "an inline menu fill, by its tab",
        () => orchestrator.fillInlineMenuCipher(tab(), login()),
        [1, undefined],
      ],
      ["a collect, by its frame", () => orchestrator.collectPageDetails(tab(), 3), [1, 3]],
      ["a triage, by its tab", () => orchestrator.collectAutofillTriage(1), [1, undefined]],
    ])("listens for the end of the lifecycle of %s", async (_, start, scope) => {
      start();
      await settle();

      expect(lifecycleService.lifecycleEnded$).toHaveBeenCalledWith(...scope);
    });

    it.each<[string, () => void]>([
      ["its tab's lifecycle ends", () => completeLifecycle(1, undefined)],
      ["its caller's token is cancelled", () => caller.cancel()],
    ])("cancels a fill that has not committed when %s", async (_, end) => {
      // the fill waits for its tab to monitor before it reads the page
      monitoringOf(1).next(false);
      const result = orchestrator.autofillTabWithCipher(tab(), login(), {}, caller.token);
      await drain();

      end();
      monitoringOf(1).next(true);
      await drain();

      await expect(result).resolves.toEqual({ outcome: AutofillOutcome.Cancelled });
      expect(autofillService.doAutoFill).not.toHaveBeenCalled();
    });

    it("cancels an eager fill whose transition expires before it commits", async () => {
      const selection = deferred<CipherView>();
      fillCipherPolicy.lastUsedForUrl.mockReturnValue(selection.promise);
      report();
      await drain();

      latestReport.cancel();
      selection.resolve(login());
      await drain();

      expect(autofillService.doAutoFill).not.toHaveBeenCalled();
    });

    it("does not cancel a fill of a tab when the lifecycle of one of its frames ends", async () => {
      const selection = deferred<CipherView>();
      fillCipherPolicy.nextCipherForUrl.mockReturnValue(selection.promise);
      orchestrator.autofillActiveTabFromCommand(tab());
      await drain();

      completeLifecycle(1, 0);
      selection.resolve(login());
      await drain();

      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(1);
    });

    it.each<[string, () => Promise<unknown>]>([
      ["a fill", () => orchestrator.autofillTabWithCipher(tab(), login())],
      ["a collect", () => orchestrator.collectPageDetails(tab())],
    ])("stops listening once %s completes", async (_, start) => {
      const result = start();
      await drain();
      await result;

      expect(completions$.observed).toBe(false);
    });

    it("denies a fill requested while no account is active", async () => {
      activeAccount$.next(null);

      const result = orchestrator.autofillTabWithCipher(tab(), login());
      await drain();

      await expect(result).resolves.toEqual({ outcome: AutofillOutcome.Denied });
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
    });

    // A fill carries the account and the document of the moment it was requested, so a switch or a
    // navigation while it waits for its lease cannot aim it at another.
    it.each<[string, () => void]>([
      ["the active account switches", () => activeAccount$.next({ id: OTHER_USER })],
      ["the tab navigates", navigate],
    ])("denies a fill that waited for its lease while %s", async (_, change) => {
      const release = holdCommit();
      report({ frameId: 0 });
      await drain();
      // the eager fill has committed, so the user's fill waits for it to complete
      const result = orchestrator.autofillTabWithCipher(tab(), login({ id: "chosen" }));
      await settle();

      change();
      release();
      await drain();

      await expect(result).resolves.toEqual({ outcome: AutofillOutcome.Denied });
      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(1);
    });
  });

  describe("collects", () => {
    it("waits for the tab to monitor, then collects", async () => {
      monitoringOf(1).next(false);

      const result = orchestrator.collectPageDetails(tab(), 0);
      await drain();
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
      monitoringOf(1).next(true);
      await drain();

      await expect(result).resolves.toEqual([pageOf(1, 0)]);
    });

    it("settles the answers of a tab's frames into one", async () => {
      const answers = new Subject<PageDetail[]>();
      autofillService.collectPageDetailsFromTab$.mockReturnValue(answers);
      let collected: PageDetail[] | undefined;
      void orchestrator.collectPageDetails(tab()).then((value) => (collected = value));
      await settle();

      answers.next([pageOf(1, 0)]);
      await jest.advanceTimersByTimeAsync(SETTLE_MS - 1);
      answers.next([pageOf(1, 0), pageOf(1, 3)]);
      await jest.advanceTimersByTimeAsync(SETTLE_MS - 1);
      expect(collected).toBeUndefined();
      await jest.advanceTimersByTimeAsync(1);

      expect(collected).toEqual([pageOf(1, 0), pageOf(1, 3)]);
    });

    it.each<[string, (caller: CancellationSource) => void]>([
      ["its caller's token is cancelled", (caller) => caller.cancel()],
      ["its tab's lifecycle ends", () => completeLifecycle(1, undefined)],
      ["the tab's monitoring state is no longer known", () => monitoringOf(1).complete()],
    ])("resolves to no page details when %s while it waits", async (_, end) => {
      monitoringOf(1).next(false);
      const caller = cancellationToken();
      const result = orchestrator.collectPageDetails(tab(), undefined, caller.token);
      await drain();

      end(caller);

      await expect(result).resolves.toEqual([]);
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
    });

    it("resolves to no page details when it is cancelled while the answers settle", async () => {
      autofillService.collectPageDetailsFromTab$.mockReturnValue(new Subject());
      const caller = cancellationToken();
      const result = orchestrator.collectPageDetails(tab(), undefined, caller.token);
      await settle();

      caller.cancel();

      await expect(result).resolves.toEqual([]);
    });

    it("resolves to no page details for a tab without an id, and collects nothing", async () => {
      await expect(orchestrator.collectPageDetails(noIdTab())).resolves.toEqual([]);
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
    });

    describe("of the triage", () => {
      const answer = { pageDetails: {}, targetFieldRef: undefined } as any;
      let sendTabsMessage: jest.SpyInstance;

      beforeEach(() => {
        sendTabsMessage = jest
          .spyOn(BrowserApi, "sendTabsMessage")
          .mockImplementation(((_tabId: number, _message: any, _options: any, cb: any) =>
            cb(answer)) as any);
      });

      afterEach(() => {
        (chrome.runtime as any).lastError = undefined;
      });

      it("waits for the tab to monitor, then resolves to the frame's answer", async () => {
        monitoringOf(1).next(false);

        const result = orchestrator.collectAutofillTriage(1, 0);
        await drain();
        expect(sendTabsMessage).not.toHaveBeenCalled();
        monitoringOf(1).next(true);

        await expect(result).resolves.toBe(answer);
        expect(sendTabsMessage).toHaveBeenCalledWith(
          1,
          { command: "collectAutofillTriage" },
          { frameId: 0 },
          expect.any(Function),
        );
      });

      it("resolves to undefined when the tab has no receiver", async () => {
        (chrome.runtime as any).lastError = { message: "Could not establish connection" };

        await expect(orchestrator.collectAutofillTriage(1)).resolves.toBeUndefined();
      });

      it("resolves to undefined when it is cancelled while it waits", async () => {
        monitoringOf(1).next(false);
        const caller = cancellationToken();
        const result = orchestrator.collectAutofillTriage(1, undefined, caller.token);
        await drain();

        caller.cancel();

        await expect(result).resolves.toBeUndefined();
        expect(sendTabsMessage).not.toHaveBeenCalled();
      });
    });
  });

  describe("fillInlineMenuCipher", () => {
    const named = (...names: string[]) =>
      createPageDetailMock({
        frameId: 0,
        tab: tab(),
        details: createAutofillPageDetailsMock({
          fields: names.map((htmlName) => createAutofillFieldMock({ htmlName })),
        }),
      });

    it("fills only the collected fields its caller allows", async () => {
      autofillService.collectPageDetailsFromTab$.mockReturnValue(of([named("user", "password")]));

      const result = orchestrator.fillInlineMenuCipher(
        tab(),
        login(),
        {},
        (field) => field.htmlName === "password",
      );
      await drain();
      await result;

      expect(filled().pageDetails[0].details.fields).toEqual([
        expect.objectContaining({ htmlName: "password" }),
      ]);
    });

    it("hands on its caller's flags", async () => {
      const result = orchestrator.fillInlineMenuCipher(tab(), login(), {
        focusedFieldOpid: "field-1",
      });
      await drain();
      await result;

      expect(filled()).toEqual(expect.objectContaining({ focusedFieldOpid: "field-1" }));
    });

    it("ignores the page details and the options only a plan decides, from an untyped caller", async () => {
      const smuggled = {
        pageDetails: [named("ignored")],
        autoSubmitLogin: true,
        allowUntrustedIframe: false,
      } as unknown as FillOptions;

      const result = orchestrator.fillInlineMenuCipher(tab(), login(), smuggled);
      await drain();
      await result;

      expect(filled()).toEqual(
        expect.objectContaining({ autoSubmitLogin: false, allowUntrustedIframe: true }),
      );
      expect(filled().pageDetails).toEqual([pageOf(1, 0)]);
    });

    it("denies a fill of a tab without an id, and does nothing", async () => {
      const result = await orchestrator.fillInlineMenuCipher(noIdTab(), login());

      expect(result).toEqual({ outcome: AutofillOutcome.Denied });
      expect(lifecycleService.lifecycleEnded$).not.toHaveBeenCalled();
    });
  });

  describe("resilience", () => {
    it("logs a fill that no caller awaits when it fails, and fills again after", async () => {
      autofillService.doAutoFill.mockRejectedValueOnce(new Error("boom"));

      orchestrator.autofillActiveTabFromCommand(tab());
      await drain();
      expect(logService.error).toHaveBeenCalledWith(expect.any(Error));

      orchestrator.autofillActiveTabFromCommand(tab());
      await drain();
      expect(autofillService.doAutoFill).toHaveBeenCalledTimes(2);
    });

    it("rejects a fill whose caller awaits it when it fails, and logs nothing", async () => {
      autofillService.doAutoFill.mockRejectedValueOnce(new Error("boom"));

      const result = orchestrator.autofillTabWithCipher(tab(), login());
      const rejected = expect(result).rejects.toThrow("boom");
      await drain();

      await rejected;
      expect(logService.error).not.toHaveBeenCalled();
    });

    it("runs no fill for a tab whose monitoring state is never known", async () => {
      lifecycleService.monitoring$.mockReturnValue(EMPTY);

      const result = orchestrator.autofillTabWithCipher(tab(), login());
      await drain();

      await expect(result).resolves.toEqual({ outcome: AutofillOutcome.Invalid });
      expect(autofillService.collectPageDetailsFromTab$).not.toHaveBeenCalled();
    });
  });
});
