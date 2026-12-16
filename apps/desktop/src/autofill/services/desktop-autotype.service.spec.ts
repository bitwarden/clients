import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Observable, Subject, throwError } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import {
  AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION,
  AutotypePairingData,
} from "@bitwarden/common/desktop-native/models/autotype-pairing-data";
import { DesktopAutotypePairingUri } from "@bitwarden/common/desktop-native/models/desktop-autotype-pairing-uri";
import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { IpcService } from "@bitwarden/common/platform/ipc";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { StateProvider } from "@bitwarden/common/platform/state";
import { FakeAccountService, FakeStateProvider, mockAccountInfoWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { LogService } from "@bitwarden/logging";
import {
  AutotypeRenderDriver,
  AutotypeRunningApp,
  autotypeRequestSetEnabled,
  autotypeRequestSetKeyboardShortcut,
  IpcClient,
  registerAutotypeRenderHandlers,
} from "@bitwarden/sdk-internal";

import { DEFAULT_KEYBOARD_SHORTCUT } from "../models/main-autotype-keyboard-shortcut";

import { DesktopAutotypeGaPolicyService } from "./desktop-autotype-ga-policy.service";
import {
  AUTOTYPE_GA_ENABLED,
  AUTOTYPE_GA_KEYBOARD_SHORTCUT,
  AUTOTYPE_IPC_TIMEOUT_MS,
  AutotypeState,
  DesktopAutotypeService,
} from "./desktop-autotype.service";

jest.mock("@bitwarden/sdk-internal", () => ({
  autotypeRequestSetEnabled: jest.fn(),
  autotypeRequestSetKeyboardShortcut: jest.fn(),
  registerAutotypeRenderHandlers: jest.fn(),
}));

jest.mock("@bitwarden/common/platform/abstractions/sdk/sdk-load.service", () => ({
  SdkLoadService: { Ready: Promise.resolve() },
}));

describe("DesktopAutotypeService", () => {
  const userA = Utils.newGuid() as UserId;
  const userB = Utils.newGuid() as UserId;

  let service: DesktopAutotypeService;

  let accountService: FakeAccountService;
  let stateProvider: FakeStateProvider;
  let mockAuthService: MockProxy<AuthService>;
  let mockCipherService: MockProxy<CipherService>;
  let mockConfigService: MockProxy<ConfigService>;
  let mockPlatformUtilsService: MockProxy<PlatformUtilsService>;
  let mockBillingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let mockDesktopAutotypeGaPolicyService: MockProxy<DesktopAutotypeGaPolicyService>;
  let mockLogService: MockProxy<LogService>;
  let ipcClient: IpcClient;
  let mockIpcService: MockProxy<IpcService>;

  // Each request sent to the main process, in order: `["enabled", true]` or `["shortcut", keys]`
  let requestsToMain: Array<["enabled", boolean] | ["shortcut", string[]]>;
  // Stands in for the signal `AbortSignal.timeout(...)` returns
  let timeoutSignal: AbortSignal;
  // The desktop test environment's jsdom predates `AbortSignal.timeout`, which Electron provides
  const originalTimeout = (AbortSignal as any).timeout;

  let gaPolicySubjects: Map<UserId, BehaviorSubject<boolean | null>>;
  let gaPolicyShortcutSubjects: Map<UserId, BehaviorSubject<string[] | null>>;
  let mvpFlagSubjects: Map<UserId, BehaviorSubject<boolean>>;
  let gaFlagSubjects: Map<UserId, BehaviorSubject<boolean>>;
  let authStatusSubjects: Map<UserId, BehaviorSubject<AuthenticationStatus>>;
  let premiumSubjects: Map<UserId, BehaviorSubject<boolean>>;
  let cipherViewsSubjects: Map<UserId, BehaviorSubject<CipherView[] | null>>;

  // Each account's inputs to whether Autotype is on. By default an account is unlocked and has
  // premium, but has neither Autotype flag.
  function subjectFor<T>(subjects: Map<UserId, BehaviorSubject<T>>, userId: UserId, initial: T) {
    if (!subjects.has(userId)) {
      subjects.set(userId, new BehaviorSubject<T>(initial));
    }
    return subjects.get(userId)!;
  }
  const mvpFlagFor = (userId: UserId) => subjectFor(mvpFlagSubjects, userId, false);
  const gaFlagFor = (userId: UserId) => subjectFor(gaFlagSubjects, userId, false);
  const authStatusFor = (userId: UserId) =>
    subjectFor(authStatusSubjects, userId, AuthenticationStatus.Unlocked);
  const premiumFor = (userId: UserId) => subjectFor(premiumSubjects, userId, true);
  // Each account's decrypted vault. `null` while it's being decrypted, as `cipherViews$` does.
  const cipherViewsFor = (userId: UserId) =>
    subjectFor<CipherView[] | null>(cipherViewsSubjects, userId, []);

  const enabledState = (userId: UserId) =>
    stateProvider.singleUser.getFake(userId, AUTOTYPE_GA_ENABLED);
  const keyboardShortcutState = (userId: UserId) =>
    stateProvider.singleUser.getFake(userId, AUTOTYPE_GA_KEYBOARD_SHORTCUT);
  const gaPolicyFor = (userId: UserId) => {
    if (!gaPolicySubjects.has(userId)) {
      gaPolicySubjects.set(userId, new BehaviorSubject<boolean | null>(null));
    }
    return gaPolicySubjects.get(userId)!;
  };
  const gaPolicyShortcutFor = (userId: UserId) => {
    if (!gaPolicyShortcutSubjects.has(userId)) {
      gaPolicyShortcutSubjects.set(userId, new BehaviorSubject<string[] | null>(null));
    }
    return gaPolicyShortcutSubjects.get(userId)!;
  };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  function collect<T>(observable$: Observable<T>) {
    const emissions: T[] = [];
    const subscription = observable$.subscribe((value) => emissions.push(value));
    return { emissions, subscription };
  }

  beforeEach(async () => {
    gaPolicySubjects = new Map();
    gaPolicyShortcutSubjects = new Map();
    mvpFlagSubjects = new Map();
    gaFlagSubjects = new Map();
    authStatusSubjects = new Map();
    premiumSubjects = new Map();
    cipherViewsSubjects = new Map();

    accountService = new FakeAccountService({
      [userA]: mockAccountInfoWith({ email: "a@bitwarden.com", name: "User A" }),
      [userB]: mockAccountInfoWith({ email: "b@bitwarden.com", name: "User B" }),
    });
    await accountService.switchAccount(userA);
    stateProvider = new FakeStateProvider(accountService);

    mockAuthService = mock<AuthService>();
    mockAuthService.authStatusFor$.mockImplementation((userId) => authStatusFor(userId));

    mockCipherService = mock<CipherService>();
    mockCipherService.cipherViews$.mockImplementation(
      (userId) => cipherViewsFor(userId) as Observable<CipherView[]>,
    );

    // The MVP and GA flags are separate per account: both on resolves to `Off`, so a single
    // shared value would make the `Ga` state unreachable.
    mockConfigService = mock<ConfigService>();
    mockConfigService.userCachedFeatureFlag$.mockImplementation((flag, userId) => {
      if (flag === FeatureFlag.WindowsDesktopAutotypeGA) {
        return gaFlagFor(userId);
      }
      if (flag === FeatureFlag.WindowsDesktopAutotype) {
        return mvpFlagFor(userId);
      }
      throw new Error(`Unexpected feature flag requested in test: ${flag}`);
    });

    mockPlatformUtilsService = mock<PlatformUtilsService>();
    mockPlatformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);

    mockBillingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    mockBillingAccountProfileStateService.hasPremiumFromAnySource$.mockImplementation((userId) =>
      premiumFor(userId),
    );

    mockDesktopAutotypeGaPolicyService = mock<DesktopAutotypeGaPolicyService>();
    mockDesktopAutotypeGaPolicyService.autotypeGaDefaultSettingFor$.mockImplementation((userId) =>
      gaPolicyFor(userId).asObservable(),
    );
    mockDesktopAutotypeGaPolicyService.autotypeGaDefaultKeyboardShortcutFor$.mockImplementation(
      (userId) => gaPolicyShortcutFor(userId).asObservable(),
    );

    mockLogService = mock<LogService>();

    ipcClient = {} as IpcClient;
    mockIpcService = mock<IpcService>({ client: ipcClient });

    // Main applies every request unless a test says otherwise
    requestsToMain = [];
    (autotypeRequestSetEnabled as jest.Mock).mockImplementation(async (_client, enabled) => {
      requestsToMain.push(["enabled", enabled]);
      return { success: true };
    });
    (autotypeRequestSetKeyboardShortcut as jest.Mock).mockImplementation(
      async (_client, shortcut) => {
        requestsToMain.push(["shortcut", shortcut]);
        return { success: true };
      },
    );
    (registerAutotypeRenderHandlers as jest.Mock).mockResolvedValue(undefined);
    timeoutSignal = new AbortController().signal;
    (AbortSignal as any).timeout = jest.fn(() => timeoutSignal);

    TestBed.configureTestingModule({
      providers: [
        DesktopAutotypeService,
        { provide: AccountService, useValue: accountService },
        { provide: AuthService, useValue: mockAuthService },
        { provide: CipherService, useValue: mockCipherService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: StateProvider, useValue: stateProvider },
        { provide: PlatformUtilsService, useValue: mockPlatformUtilsService },
        {
          provide: BillingAccountProfileStateService,
          useValue: mockBillingAccountProfileStateService,
        },
        {
          provide: DesktopAutotypeGaPolicyService,
          useValue: mockDesktopAutotypeGaPolicyService,
        },
        { provide: LogService, useValue: mockLogService },
        { provide: IpcService, useValue: mockIpcService },
      ],
    });

    service = TestBed.inject(DesktopAutotypeService);
  });

  afterEach(() => {
    service.ngOnDestroy();
    jest.clearAllMocks();
    (AbortSignal as any).timeout = originalTimeout;
  });

  describe("constructor", () => {
    it("should create the service", () => {
      expect(service).toBeTruthy();
    });

    it("should initialize observables", () => {
      expect(service.autotypeEnabledUserSetting$).toBeDefined();
      expect(service.autotypeKeyboardShortcut$).toBeDefined();
      expect(service.activeAutotypeState$).toBeDefined();
    });
  });

  describe("activeAutotypeState$", () => {
    const OFF: AutotypeState = { enabled: false, keyboardShortcut: DEFAULT_KEYBOARD_SHORTCUT };
    const on = (keyboardShortcut: string[] = DEFAULT_KEYBOARD_SHORTCUT): AutotypeState => ({
      enabled: true,
      keyboardShortcut,
    });

    // Gives the account everything it needs for Autotype to be on
    function qualify(userId: UserId, keyboardShortcut?: string[]) {
      gaFlagFor(userId).next(true);
      enabledState(userId).nextState(true);
      if (keyboardShortcut != null) {
        keyboardShortcutState(userId).nextState(keyboardShortcut);
      }
    }

    describe("basics", () => {
      it("is off first, then the active account's state", () => {
        qualify(userA);

        const { emissions, subscription } = collect(service.activeAutotypeState$);

        expect(emissions).toEqual([OFF, on()]);
        subscription.unsubscribe();
      });

      it("is off when there is no active account", async () => {
        qualify(userA);
        await accountService.switchAccount(null);

        const { emissions, subscription } = collect(service.activeAutotypeState$);

        expect(emissions).toEqual([OFF]);
        subscription.unsubscribe();
      });

      it("is on with the active account's own shortcut", () => {
        qualify(userA, ["Super", "K"]);

        const { emissions, subscription } = collect(service.activeAutotypeState$);

        expect(emissions).toEqual([OFF, on(["Super", "K"])]);
        subscription.unsubscribe();
      });

      it.each<[string, () => void]>([
        ["the GA flag is off", () => gaFlagFor(userA).next(false)],
        [
          "only the MVP flag is on",
          () => {
            gaFlagFor(userA).next(false);
            mvpFlagFor(userA).next(true);
          },
        ],
        ["both flags are on", () => mvpFlagFor(userA).next(true)],
        ["the account is locked", () => authStatusFor(userA).next(AuthenticationStatus.Locked)],
        [
          "the account is logged out",
          () => authStatusFor(userA).next(AuthenticationStatus.LoggedOut),
        ],
        ["the account has no premium", () => premiumFor(userA).next(false)],
        ["the setting was never saved", () => enabledState(userA).nextState(null)],
        ["the setting is off", () => enabledState(userA).nextState(false)],
      ])("stays off when %s", (_, arrange) => {
        qualify(userA);
        arrange();

        const { emissions, subscription } = collect(service.activeAutotypeState$);

        expect(emissions).toEqual([OFF]);
        subscription.unsubscribe();
      });
    });

    describe("lock and unlock", () => {
      it("turns off when the active account locks, and on again when it unlocks", () => {
        qualify(userA);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        authStatusFor(userA).next(AuthenticationStatus.Locked);
        authStatusFor(userA).next(AuthenticationStatus.Unlocked);

        expect(emissions).toEqual([OFF, on(), OFF, on()]);
        subscription.unsubscribe();
      });
    });

    describe("account switches", () => {
      it("turns off, then on with the new account's shortcut", async () => {
        qualify(userA, ["Control", "Alt", "A"]);
        qualify(userB, ["Super", "K"]);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        await accountService.switchAccount(userB);

        expect(emissions).toEqual([OFF, on(["Control", "Alt", "A"]), OFF, on(["Super", "K"])]);
        subscription.unsubscribe();
      });

      it("turns off first even when both accounts use the same shortcut", async () => {
        qualify(userA);
        qualify(userB);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        await accountService.switchAccount(userB);

        expect(emissions).toEqual([OFF, on(), OFF, on()]);
        subscription.unsubscribe();
      });

      it("never turns on for a new account without premium, not even briefly", async () => {
        qualify(userA);
        qualify(userB);
        premiumFor(userB).next(false);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        await accountService.switchAccount(userB);

        expect(emissions).toEqual([OFF, on(), OFF]);
        subscription.unsubscribe();
      });

      it("stays off after switching to a locked account", async () => {
        qualify(userA);
        qualify(userB);
        authStatusFor(userB).next(AuthenticationStatus.Locked);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        await accountService.switchAccount(userB);

        expect(emissions).toEqual([OFF, on(), OFF]);
        subscription.unsubscribe();
      });

      it("ignores a late value from the previous account after a switch", async () => {
        const latePremiumForB = new Subject<boolean>();
        mockBillingAccountProfileStateService.hasPremiumFromAnySource$.mockImplementation(
          (userId) => (userId === userB ? latePremiumForB : premiumFor(userId)),
        );
        qualify(userA, ["Control", "Alt", "A"]);
        qualify(userB, ["Super", "K"]);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        await accountService.switchAccount(userB);
        await accountService.switchAccount(userA);
        latePremiumForB.next(true);

        expect(emissions).toEqual([
          OFF,
          on(["Control", "Alt", "A"]),
          OFF,
          on(["Control", "Alt", "A"]),
        ]);
        subscription.unsubscribe();
      });

      it("emits nothing when switching to the account that's already active", async () => {
        qualify(userA);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        await accountService.switchAccount(userA);

        expect(emissions).toEqual([OFF, on()]);
        subscription.unsubscribe();
      });
    });

    describe("login and logout", () => {
      it("is off for a new account that becomes active while locked, then on once it unlocks", async () => {
        qualify(userB);
        authStatusFor(userB).next(AuthenticationStatus.Locked);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        await accountService.switchAccount(userB);
        authStatusFor(userB).next(AuthenticationStatus.Unlocked);

        expect(emissions).toEqual([OFF, on()]);
        subscription.unsubscribe();
      });

      it("turns off when the active account logs out, and stays off with no account left", async () => {
        qualify(userA);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        authStatusFor(userA).next(AuthenticationStatus.LoggedOut);
        await accountService.switchAccount(null);

        expect(emissions).toEqual([OFF, on(), OFF]);
        subscription.unsubscribe();
      });

      it("ignores accounts in the background", () => {
        qualify(userA);
        qualify(userB);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        authStatusFor(userB).next(AuthenticationStatus.LoggedOut);
        premiumFor(userB).next(false);
        gaFlagFor(userB).next(false);
        keyboardShortcutState(userB).nextState(["Super", "K"]);

        expect(emissions).toEqual([OFF, on()]);
        subscription.unsubscribe();
      });
    });

    describe("changes for the active account", () => {
      it("turns off when the active account loses premium", () => {
        qualify(userA);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        premiumFor(userA).next(false);

        expect(emissions).toEqual([OFF, on(), OFF]);
        subscription.unsubscribe();
      });

      it("turns off when the GA flag turns off for the active account", () => {
        qualify(userA);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        gaFlagFor(userA).next(false);

        expect(emissions).toEqual([OFF, on(), OFF]);
        subscription.unsubscribe();
      });

      it("emits the current shortcut when it turns on, and each new shortcut while on", () => {
        gaFlagFor(userA).next(true);
        enabledState(userA).nextState(false);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        keyboardShortcutState(userA).nextState(["Control", "Alt", "K"]); // while off: nothing to send
        enabledState(userA).nextState(true);
        // Same number of keys, so only the keys themselves tell the two shortcuts apart
        keyboardShortcutState(userA).nextState(["Control", "Alt", "J"]);

        expect(emissions).toEqual([OFF, on(["Control", "Alt", "K"]), on(["Control", "Alt", "J"])]);
        subscription.unsubscribe();
      });

      it("emits nothing when the same shortcut is saved again", () => {
        qualify(userA, ["Control", "Alt", "K"]);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        keyboardShortcutState(userA).nextState(["Control", "Alt", "K"]);

        expect(emissions).toEqual([OFF, on(["Control", "Alt", "K"])]);
        subscription.unsubscribe();
      });
    });

    describe("errors", () => {
      it("turns off and logs when an input errors, and still handles the next account", async () => {
        const error = new Error("premium lookup failed");
        mockBillingAccountProfileStateService.hasPremiumFromAnySource$.mockImplementation(
          (userId) => (userId === userA ? throwError(() => error) : premiumFor(userId)),
        );
        qualify(userA);
        qualify(userB);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        expect(emissions).toEqual([OFF]);
        expect(mockLogService.error).toHaveBeenCalledWith(
          "Failed to work out whether Autotype is on.",
          error,
        );

        await accountService.switchAccount(userB);

        expect(emissions).toEqual([OFF, on()]);
        subscription.unsubscribe();
      });

      it("turns off when an input errors while Autotype is on", () => {
        const premiumForA = new Subject<boolean>();
        mockBillingAccountProfileStateService.hasPremiumFromAnySource$.mockImplementation(
          (userId) => (userId === userA ? premiumForA : premiumFor(userId)),
        );
        qualify(userA);
        const { emissions, subscription } = collect(service.activeAutotypeState$);
        premiumForA.next(true);

        premiumForA.error(new Error("premium lookup failed"));

        expect(emissions).toEqual([OFF, on(), OFF]);
        subscription.unsubscribe();
      });

      it("turns off and logs a synchronous throw while building an account's state, and still handles the next account", async () => {
        const error = new Error("invalid user id");
        mockAuthService.authStatusFor$.mockImplementation((userId) => {
          if (userId === userA) {
            throw error;
          }
          return authStatusFor(userId);
        });
        qualify(userA);
        qualify(userB);
        const { emissions, subscription } = collect(service.activeAutotypeState$);

        expect(emissions).toEqual([OFF]);
        expect(mockLogService.error).toHaveBeenCalledWith(
          "Failed to work out whether Autotype is on.",
          error,
        );

        await accountService.switchAccount(userB);

        expect(emissions).toEqual([OFF, on()]);
        subscription.unsubscribe();
      });
    });

    describe("dev logs", () => {
      // Runs a few state changes that each write dev logs
      async function runStateChanges() {
        qualify(userA);
        qualify(userB, ["Super", "K"]);
        const { subscription } = collect(service.activeAutotypeState$);
        authStatusFor(userA).next(AuthenticationStatus.Locked);
        authStatusFor(userA).next(AuthenticationStatus.Unlocked);
        await accountService.switchAccount(userB);
        await accountService.switchAccount(null);
        subscription.unsubscribe();
      }

      it("logs each step through debug only, so they only appear in dev builds", async () => {
        await runStateChanges();

        expect(mockLogService.debug).toHaveBeenCalledWith(
          expect.stringContaining("[Autotype] state:"),
        );
        for (const method of [mockLogService.info, mockLogService.warning, mockLogService.error]) {
          expect(method).not.toHaveBeenCalledWith(expect.stringContaining("[Autotype]"));
        }
      });

      it("never logs an account ID", async () => {
        await runStateChanges();

        const logged = JSON.stringify([
          mockLogService.debug.mock.calls,
          mockLogService.info.mock.calls,
          mockLogService.warning.mock.calls,
          mockLogService.error.mock.calls,
        ]);
        expect(logged).not.toContain(userA);
        expect(logged).not.toContain(userB);
      });
    });
  });

  describe("autotypeEnabledUserSetting$", () => {
    it("emits false when the active account has nothing stored", async () => {
      expect(await firstValueFrom(service.autotypeEnabledUserSetting$)).toBe(false);
    });

    it("emits the active account's stored value", async () => {
      enabledState(userA).nextState(true);

      expect(await firstValueFrom(service.autotypeEnabledUserSetting$)).toBe(true);
    });

    it("follows the active account", async () => {
      enabledState(userA).nextState(true);
      enabledState(userB).nextState(false);
      const { emissions, subscription } = collect(service.autotypeEnabledUserSetting$);

      await accountService.switchAccount(userB);
      await accountService.switchAccount(userA);

      expect(emissions).toEqual([true, false, true]);
      subscription.unsubscribe();
    });

    it("emits false when there is no active account", async () => {
      enabledState(userA).nextState(true);
      await accountService.switchAccount(null);

      expect(await firstValueFrom(service.autotypeEnabledUserSetting$)).toBe(false);
    });
  });

  describe("autotypeKeyboardShortcut$", () => {
    it("emits the default shortcut when the active account has nothing stored", async () => {
      expect(await firstValueFrom(service.autotypeKeyboardShortcut$)).toEqual(
        DEFAULT_KEYBOARD_SHORTCUT,
      );
    });

    it("follows the active account", async () => {
      keyboardShortcutState(userA).nextState(["Control", "Alt", "A"]);
      keyboardShortcutState(userB).nextState(["Super", "K"]);
      const { emissions, subscription } = collect(service.autotypeKeyboardShortcut$);

      await accountService.switchAccount(userB);
      await accountService.switchAccount(userA);

      expect(emissions).toEqual([
        ["Control", "Alt", "A"],
        ["Super", "K"],
        ["Control", "Alt", "A"],
      ]);
      subscription.unsubscribe();
    });

    it("emits the default shortcut when there is no active account", async () => {
      keyboardShortcutState(userA).nextState(["Control", "Alt", "A"]);
      await accountService.switchAccount(null);

      expect(await firstValueFrom(service.autotypeKeyboardShortcut$)).toEqual(
        DEFAULT_KEYBOARD_SHORTCUT,
      );
    });

    it.each([[["Shift", "1"]], [{}], ["Ctrl+K"], [["Control", 5]]])(
      "emits the default shortcut when the stored shortcut is %j",
      async (stored) => {
        keyboardShortcutState(userA).nextState(stored as unknown as string[]);

        expect(await firstValueFrom(service.autotypeKeyboardShortcut$)).toEqual(
          DEFAULT_KEYBOARD_SHORTCUT,
        );
      },
    );
  });

  describe("init", () => {
    describe("enabled setting policy default", () => {
      it("should not change the user's enabled setting on init", async () => {
        await service.init();
        await flush();

        expect(enabledState(userA).nextMock).not.toHaveBeenCalled();
        expect(await firstValueFrom(enabledState(userA).state$)).toBeNull();
      });

      it("turns autotype on when the GA policy applies and the local setting has never been set", async () => {
        gaPolicyFor(userA).next(true);

        await service.init();
        await flush();

        expect(await firstValueFrom(enabledState(userA).state$)).toBe(true);
      });

      it("turns autotype on once the GA policy starts to apply", async () => {
        await service.init();
        await flush();
        expect(enabledState(userA).nextMock).not.toHaveBeenCalled();

        gaPolicyFor(userA).next(true);
        await flush();

        expect(await firstValueFrom(enabledState(userA).state$)).toBe(true);
      });

      it.each([false, true])(
        "does not overwrite a local autotype setting the user already chose (%s)",
        async (stored) => {
          enabledState(userA).nextState(stored);
          gaPolicyFor(userA).next(true);

          await service.init();
          await flush();

          expect(enabledState(userA).nextMock).not.toHaveBeenCalled();
          expect(await firstValueFrom(enabledState(userA).state$)).toBe(stored);
        },
      );

      it("does not overwrite a false saved between reading the setting and writing the default", async () => {
        const state = enabledState(userA);
        const originalUpdate = state.update.bind(state);
        jest.spyOn(state, "update").mockImplementationOnce(async (configureState, options) => {
          // The member turns Autotype off after the default read `null`, but before its write lands.
          state.nextState(false);
          return originalUpdate(configureState, options);
        });
        gaPolicyFor(userA).next(true);

        await service.init();
        await flush();

        expect(await firstValueFrom(state.state$)).toBe(false);
      });

      it("applies the default to the active account only", async () => {
        gaPolicyFor(userB).next(true);

        await service.init();
        await flush();

        expect(
          mockDesktopAutotypeGaPolicyService.autotypeGaDefaultSettingFor$,
        ).toHaveBeenCalledWith(userA);
        expect(
          mockDesktopAutotypeGaPolicyService.autotypeGaDefaultSettingFor$,
        ).not.toHaveBeenCalledWith(userB);
        expect(enabledState(userB).nextMock).not.toHaveBeenCalled();
      });

      it("applies the default to each account as it becomes active", async () => {
        gaPolicyFor(userB).next(true);

        await service.init();
        await flush();
        await accountService.switchAccount(userB);
        await flush();

        expect(await firstValueFrom(enabledState(userA).state$)).toBeNull();
        expect(await firstValueFrom(enabledState(userB).state$)).toBe(true);
      });

      it("writes the default to the account it was for when the active account changes during the write", async () => {
        const state = enabledState(userA);
        const originalUpdate = state.update.bind(state);
        let releaseWrite: () => void = () => {};
        const writeGate = new Promise<void>((resolve) => (releaseWrite = resolve));
        jest.spyOn(state, "update").mockImplementationOnce(async (configureState, options) => {
          await writeGate;
          return originalUpdate(configureState, options);
        });
        gaPolicyFor(userA).next(true);

        await service.init();
        await flush();
        await accountService.switchAccount(userB);
        releaseWrite();
        await flush();

        expect(await firstValueFrom(enabledState(userA).state$)).toBe(true);
        expect(enabledState(userB).nextMock).not.toHaveBeenCalled();
        expect(await firstValueFrom(enabledState(userB).state$)).toBeNull();
      });

      it("logs an error for one account and still applies the default for the next account", async () => {
        const error = new Error("policy lookup failed");
        mockDesktopAutotypeGaPolicyService.autotypeGaDefaultSettingFor$.mockImplementation(
          (userId) =>
            userId === userA ? throwError(() => error) : gaPolicyFor(userId).asObservable(),
        );
        gaPolicyFor(userB).next(true);

        await service.init();
        await flush();

        expect(mockLogService.error).toHaveBeenCalledWith(
          "Failed to set Autotype enabled state.",
          error,
        );

        await accountService.switchAccount(userB);
        await flush();

        expect(await firstValueFrom(enabledState(userB).state$)).toBe(true);
      });

      it("logs a synchronous throw while building one account's stream and still applies the default for the next account", async () => {
        const error = new Error("invalid user id");
        mockDesktopAutotypeGaPolicyService.autotypeGaDefaultSettingFor$.mockImplementation(
          (userId) => {
            if (userId === userA) {
              throw error;
            }
            return gaPolicyFor(userId).asObservable();
          },
        );
        gaPolicyFor(userB).next(true);

        await service.init();
        await flush();

        expect(mockLogService.error).toHaveBeenCalledWith(
          "Failed to set Autotype enabled state.",
          error,
        );

        await accountService.switchAccount(userB);
        await flush();

        expect(await firstValueFrom(enabledState(userB).state$)).toBe(true);
      });
    });

    describe("keyboard shortcut policy default", () => {
      it("stores the policy shortcut when the local shortcut has never been set", async () => {
        gaPolicyShortcutFor(userA).next(["Super", "K"]);

        await service.init();
        await flush();

        expect(await firstValueFrom(keyboardShortcutState(userA).state$)).toEqual(["Super", "K"]);
        expect(await firstValueFrom(service.autotypeKeyboardShortcut$)).toEqual(["Super", "K"]);
      });

      it("does not overwrite a stored shortcut when the policy shortcut changes", async () => {
        gaPolicyShortcutFor(userA).next(["Super", "K"]);

        await service.init();
        await flush();

        gaPolicyShortcutFor(userA).next(["Alt", "Q"]);
        await flush();

        expect(keyboardShortcutState(userA).nextMock).toHaveBeenCalledTimes(1);
        expect(await firstValueFrom(keyboardShortcutState(userA).state$)).toEqual(["Super", "K"]);
      });

      it("does not overwrite a local keyboard shortcut the user already chose", async () => {
        keyboardShortcutState(userA).nextState(["Control", "Alt", "A"]);
        gaPolicyShortcutFor(userA).next(["Super", "K"]);

        await service.init();
        await flush();

        expect(keyboardShortcutState(userA).nextMock).not.toHaveBeenCalled();
        expect(await firstValueFrom(keyboardShortcutState(userA).state$)).toEqual([
          "Control",
          "Alt",
          "A",
        ]);
      });

      it("uses the built-in shortcut when there is no local shortcut and no policy shortcut", async () => {
        await service.init();
        await flush();

        expect(await firstValueFrom(service.autotypeKeyboardShortcut$)).toEqual(
          DEFAULT_KEYBOARD_SHORTCUT,
        );
        expect(keyboardShortcutState(userA).nextMock).not.toHaveBeenCalled();
        expect(await firstValueFrom(keyboardShortcutState(userA).state$)).toBeNull();
      });

      it("applies each account's own policy shortcut as it becomes active", async () => {
        gaPolicyShortcutFor(userA).next(["Super", "K"]);
        gaPolicyShortcutFor(userB).next(["Alt", "Q"]);

        await service.init();
        await flush();
        await accountService.switchAccount(userB);
        await flush();

        expect(
          mockDesktopAutotypeGaPolicyService.autotypeGaDefaultKeyboardShortcutFor$,
        ).toHaveBeenCalledWith(userA);
        expect(
          mockDesktopAutotypeGaPolicyService.autotypeGaDefaultKeyboardShortcutFor$,
        ).toHaveBeenCalledWith(userB);
        expect(await firstValueFrom(keyboardShortcutState(userA).state$)).toEqual(["Super", "K"]);
        expect(await firstValueFrom(keyboardShortcutState(userB).state$)).toEqual(["Alt", "Q"]);
      });

      it("logs an error and still applies the enabled default", async () => {
        const error = new Error("policy lookup failed");
        mockDesktopAutotypeGaPolicyService.autotypeGaDefaultKeyboardShortcutFor$.mockReturnValue(
          throwError(() => error),
        );
        gaPolicyFor(userA).next(true);

        await service.init();
        await flush();

        expect(mockLogService.error).toHaveBeenCalledWith(
          "Failed to set Autotype keyboard shortcut.",
          error,
        );
        expect(await firstValueFrom(enabledState(userA).state$)).toBe(true);
      });
    });

    it("follows whether Autotype is on for the active account", async () => {
      gaFlagFor(userA).next(true);
      enabledState(userA).nextState(true);

      await service.init();
      await flush();

      expect(mockAuthService.authStatusFor$).toHaveBeenCalledWith(userA);
      expect(mockLogService.debug).toHaveBeenCalledWith(
        expect.stringContaining("[Autotype] state:"),
      );
    });

    it("does nothing on devices other than Windows", async () => {
      mockPlatformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);
      gaPolicyFor(userA).next(true);
      gaPolicyShortcutFor(userA).next(["Super", "K"]);
      gaFlagFor(userA).next(true);

      await service.init();
      await flush();

      expect(
        mockDesktopAutotypeGaPolicyService.autotypeGaDefaultSettingFor$,
      ).not.toHaveBeenCalled();
      expect(
        mockDesktopAutotypeGaPolicyService.autotypeGaDefaultKeyboardShortcutFor$,
      ).not.toHaveBeenCalled();
      expect(enabledState(userA).nextMock).not.toHaveBeenCalled();
      expect(keyboardShortcutState(userA).nextMock).not.toHaveBeenCalled();
      expect(mockAuthService.authStatusFor$).not.toHaveBeenCalled();
      expect(mockLogService.debug).not.toHaveBeenCalledWith(
        expect.stringContaining("[Autotype] state:"),
      );
      expect(autotypeRequestSetEnabled).not.toHaveBeenCalled();
      expect(autotypeRequestSetKeyboardShortcut).not.toHaveBeenCalled();
    });
  });

  describe("answering the main process's request for credentials", () => {
    const focusedApp: AutotypeRunningApp = { name: "Notepad", path: "%WINDIR%\\notepad.exe" };

    // Gives the account everything it needs for Autotype to be on
    function qualify(userId: UserId) {
      gaFlagFor(userId).next(true);
      enabledState(userId).nextState(true);
    }

    // A login paired with an app
    function pairedLogin(
      username: string,
      password: string,
      app: AutotypeRunningApp = focusedApp,
    ): CipherView {
      const data: AutotypePairingData = {
        metadata: {
          schemaVersion: { ...AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION },
          pairingTimestamp: 1_000,
        },
        appData: { name: app.name, normalizedPath: app.path },
        clientData: { packagingType: "windows-exe" },
      };
      const cipher = new CipherView();
      cipher.id = Utils.newGuid();
      cipher.login = new LoginView();
      cipher.login.username = username;
      cipher.login.password = password;
      const loginUri = new LoginUriView();
      loginUri.uri = new DesktopAutotypePairingUri(
        DesktopAutotypePairingUri.CurrentVersion,
        data,
      ).toString();
      cipher.login.uris = [loginUri];
      return cipher;
    }

    // Initializes the service and returns the driver it registered with the SDK
    async function registeredDriver(): Promise<AutotypeRenderDriver> {
      await service.init();
      await flush();
      return (registerAutotypeRenderHandlers as jest.Mock).mock.calls[0][1];
    }

    it("registers the handler on the IPC client before sending the state to main", async () => {
      qualify(userA);
      const calls: string[] = [];
      (registerAutotypeRenderHandlers as jest.Mock).mockImplementation(async () => {
        calls.push("register");
      });
      (autotypeRequestSetEnabled as jest.Mock).mockImplementation(async () => {
        calls.push("setEnabled");
        return { success: true };
      });

      await service.init();
      await flush();

      expect(registerAutotypeRenderHandlers).toHaveBeenCalledWith(ipcClient, expect.anything());
      expect(calls[0]).toBe("register");
      expect(calls).toContain("setEnabled");
    });

    it("doesn't register the handler on devices other than Windows", async () => {
      mockPlatformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);

      await service.init();

      expect(registerAutotypeRenderHandlers).not.toHaveBeenCalled();
    });

    it("logs a failed registration and still sends the state to main", async () => {
      const error = new Error("registration failed");
      (registerAutotypeRenderHandlers as jest.Mock).mockRejectedValue(error);

      await service.init();
      await flush();

      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to register the Autotype credentials handler.",
        error,
      );
      expect(autotypeRequestSetEnabled).toHaveBeenCalled();
    });

    it("answers with the username and password of the login paired with the focused app", async () => {
      qualify(userA);
      cipherViewsFor(userA).next([
        pairedLogin("other-user", "other-pass", { name: "Other app", path: "C:\\other.exe" }),
        pairedLogin("user", "secret"),
      ]);
      const driver = await registeredDriver();

      await expect(driver.get_autotype_credentials(focusedApp)).resolves.toEqual({
        username: "user",
        password: "secret",
      });
    });

    it("answers with nothing when no eligible login is paired with the focused app", async () => {
      qualify(userA);
      cipherViewsFor(userA).next([
        pairedLogin("user", "secret", { name: "Other app", path: "C:\\other.exe" }),
      ]);
      const driver = await registeredDriver();

      await expect(driver.get_autotype_credentials(focusedApp)).resolves.toBeUndefined();
    });

    it("only looks at the active account's vault", async () => {
      qualify(userA);
      qualify(userB);
      cipherViewsFor(userB).next([pairedLogin("user-b", "secret-b")]);
      const driver = await registeredDriver();

      await expect(driver.get_autotype_credentials(focusedApp)).resolves.toBeUndefined();

      expect(mockCipherService.cipherViews$).toHaveBeenCalledWith(userA);
      expect(mockCipherService.cipherViews$).not.toHaveBeenCalledWith(userB);
    });

    it("answers with nothing when there is no active account", async () => {
      qualify(userA);
      cipherViewsFor(userA).next([pairedLogin("user", "secret")]);
      const driver = await registeredDriver();
      await accountService.switchAccount(null);

      await expect(driver.get_autotype_credentials(focusedApp)).resolves.toBeUndefined();
    });

    it.each<[string, () => void]>([
      ["it has no premium", () => premiumFor(userA).next(false)],
      ["it's locked", () => authStatusFor(userA).next(AuthenticationStatus.Locked)],
      ["its setting is off", () => enabledState(userA).nextState(false)],
      ["the GA flag is off for it", () => gaFlagFor(userA).next(false)],
    ])(
      "answers with nothing, without reading the vault, when Autotype is off for the active account because %s",
      async (_, turnOff) => {
        qualify(userA);
        cipherViewsFor(userA).next([pairedLogin("user", "secret")]);
        const driver = await registeredDriver();
        turnOff();

        await expect(driver.get_autotype_credentials(focusedApp)).resolves.toBeUndefined();

        expect(mockCipherService.cipherViews$).not.toHaveBeenCalled();
      },
    );

    it("waits for the vault to be decrypted", async () => {
      qualify(userA);
      cipherViewsFor(userA).next(null);
      const driver = await registeredDriver();

      const answer = driver.get_autotype_credentials(focusedApp);
      await flush();
      cipherViewsFor(userA).next([pairedLogin("user", "secret")]);

      await expect(answer).resolves.toEqual({ username: "user", password: "secret" });
    });

    it("answers with nothing when the account is locked while its vault is decrypted", async () => {
      qualify(userA);
      cipherViewsFor(userA).next(null);
      const driver = await registeredDriver();

      const answer = driver.get_autotype_credentials(focusedApp);
      await flush();
      authStatusFor(userA).next(AuthenticationStatus.Locked);
      cipherViewsFor(userA).next([pairedLogin("user", "secret")]);

      await expect(answer).resolves.toBeUndefined();
    });

    it("answers with nothing when the active account changes while its vault is decrypted", async () => {
      qualify(userA);
      qualify(userB);
      cipherViewsFor(userA).next(null);
      const driver = await registeredDriver();

      const answer = driver.get_autotype_credentials(focusedApp);
      await flush();
      await accountService.switchAccount(userB);
      cipherViewsFor(userA).next([pairedLogin("user", "secret")]);

      await expect(answer).resolves.toBeUndefined();
    });

    it("logs an error and answers with nothing when the vault can't be read", async () => {
      qualify(userA);
      const error = new Error("decryption failed");
      mockCipherService.cipherViews$.mockReturnValue(throwError(() => error));
      const driver = await registeredDriver();

      await expect(driver.get_autotype_credentials(focusedApp)).resolves.toBeUndefined();

      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to find the Autotype credentials.",
        error,
      );
    });

    it("never logs the focused app, the credentials, or an account ID", async () => {
      const secrets = {
        name: "Jane's Secret App",
        path: "C:\\Users\\Jane\\Secret\\secret.exe",
        username: "jane-username-7f3a",
        password: "jane-password-9c2e",
      };
      const app = { name: secrets.name, path: secrets.path };
      qualify(userA);
      cipherViewsFor(userA).next([pairedLogin(secrets.username, secrets.password, app)]);
      const driver = await registeredDriver();

      await expect(driver.get_autotype_credentials(app)).resolves.toEqual({
        username: secrets.username,
        password: secrets.password,
      });
      await driver.get_autotype_credentials({ name: "Other app", path: "C:\\other.exe" });

      expect(mockLogService.debug).toHaveBeenCalledWith(
        expect.stringContaining("[Autotype] credentials:"),
      );
      for (const method of [mockLogService.info, mockLogService.warning, mockLogService.error]) {
        expect(method).not.toHaveBeenCalledWith(expect.stringContaining("[Autotype]"));
      }
      const logged = JSON.stringify([
        mockLogService.debug.mock.calls,
        mockLogService.info.mock.calls,
        mockLogService.warning.mock.calls,
        mockLogService.error.mock.calls,
      ]);
      for (const value of [...Object.values(secrets), "Jane", userA]) {
        expect(logged).not.toContain(value);
      }
    });
  });

  describe("sending the state to the main process", () => {
    // Gives the account everything it needs for Autotype to be on
    function qualify(userId: UserId, keyboardShortcut?: string[]) {
      gaFlagFor(userId).next(true);
      enabledState(userId).nextState(true);
      if (keyboardShortcut != null) {
        keyboardShortcutState(userId).nextState(keyboardShortcut);
      }
    }

    // A request that stays open until the test ends it
    function pendingRequest() {
      let end!: (response: { success: boolean }) => void;
      const response = new Promise<{ success: boolean }>((resolve) => (end = resolve));
      return { response, end };
    }

    it("turns Autotype off first, then sends the shortcut, then turns it on", async () => {
      qualify(userA, ["Super", "K"]);

      await service.init();
      await flush();

      expect(requestsToMain).toEqual([
        ["enabled", false],
        ["shortcut", ["Super", "K"]],
        ["enabled", true],
      ]);
    });

    it("only turns Autotype off while it's off for the active account", async () => {
      gaFlagFor(userA).next(true);

      await service.init();
      await flush();

      expect(requestsToMain).toEqual([["enabled", false]]);
    });

    it("sends every change in order: lock, unlock, and a switch to another account", async () => {
      qualify(userA);
      qualify(userB, ["Super", "K"]);
      await service.init();
      await flush();

      authStatusFor(userA).next(AuthenticationStatus.Locked);
      await flush();
      authStatusFor(userA).next(AuthenticationStatus.Unlocked);
      await flush();
      await accountService.switchAccount(userB);
      await flush();

      expect(requestsToMain).toEqual([
        ["enabled", false],
        ["shortcut", DEFAULT_KEYBOARD_SHORTCUT],
        ["enabled", true],
        ["enabled", false], // locked
        ["shortcut", DEFAULT_KEYBOARD_SHORTCUT],
        ["enabled", true], // unlocked
        ["enabled", false], // switched: off first
        ["shortcut", ["Super", "K"]],
        ["enabled", true],
      ]);
    });

    it("sends each state only after main finished with the one before", async () => {
      qualify(userA);
      const shortcutRequest = pendingRequest();
      (autotypeRequestSetKeyboardShortcut as jest.Mock).mockImplementation(
        async (_client, shortcut) => {
          requestsToMain.push(["shortcut", shortcut]);
          return shortcutRequest.response;
        },
      );
      await service.init();
      await flush();

      authStatusFor(userA).next(AuthenticationStatus.Locked);
      await flush();
      expect(requestsToMain).toEqual([
        ["enabled", false],
        ["shortcut", DEFAULT_KEYBOARD_SHORTCUT],
      ]);

      shortcutRequest.end({ success: true });
      await flush();

      expect(requestsToMain).toEqual([
        ["enabled", false],
        ["shortcut", DEFAULT_KEYBOARD_SHORTCUT],
        ["enabled", true],
        ["enabled", false],
      ]);
    });

    it("doesn't turn Autotype on when main didn't set the shortcut", async () => {
      qualify(userA);
      (autotypeRequestSetKeyboardShortcut as jest.Mock).mockImplementation(
        async (_client, shortcut) => {
          requestsToMain.push(["shortcut", shortcut]);
          return { success: false };
        },
      );

      await service.init();
      await flush();

      expect(requestsToMain).toEqual([
        ["enabled", false],
        ["shortcut", DEFAULT_KEYBOARD_SHORTCUT],
      ]);
      expect(mockLogService.warning).toHaveBeenCalledWith(
        "The main process couldn't set the Autotype shortcut.",
      );
    });

    it("doesn't turn Autotype on when the shortcut request fails", async () => {
      qualify(userA);
      const error = new Error("no handler found");
      (autotypeRequestSetKeyboardShortcut as jest.Mock).mockRejectedValue(error);

      await service.init();
      await flush();

      expect(requestsToMain).toEqual([["enabled", false]]);
      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to ask the main process to set the Autotype shortcut.",
        error,
      );
    });

    it("logs a warning when main can't turn Autotype on, for example when the shortcut is taken", async () => {
      qualify(userA);
      (autotypeRequestSetEnabled as jest.Mock).mockImplementation(async (_client, enabled) => {
        requestsToMain.push(["enabled", enabled]);
        return { success: !enabled };
      });

      await service.init();
      await flush();

      expect(mockLogService.warning).toHaveBeenCalledWith(
        "The main process couldn't turn Autotype on.",
      );
    });

    it("keeps sending later states after a request fails", async () => {
      qualify(userA);
      enabledState(userA).nextState(false);
      (autotypeRequestSetEnabled as jest.Mock).mockRejectedValueOnce(new Error("timed out"));
      await service.init();
      await flush();

      enabledState(userA).nextState(true);
      await flush();

      expect(requestsToMain).toEqual([
        ["shortcut", DEFAULT_KEYBOARD_SHORTCUT],
        ["enabled", true],
      ]);
      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to ask the main process to turn Autotype off.",
        expect.any(Error),
      );
    });

    it("logs and keeps going when IPC was never initialized", async () => {
      qualify(userA);
      const error = new Error("IpcService not initialized. Call init() first.");
      Object.defineProperty(mockIpcService, "client", {
        configurable: true,
        get: () => {
          throw error;
        },
      });

      await service.init();
      await flush();
      enabledState(userA).nextState(false);
      await flush();

      expect(requestsToMain).toEqual([]);
      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to ask the main process to turn Autotype off.",
        error,
      );
      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to ask the main process to set the Autotype shortcut.",
        error,
      );
      // The state after the failures was still sent (and failed the same way)
      expect(
        mockLogService.error.mock.calls.filter(
          ([message]) => message === "Failed to ask the main process to turn Autotype off.",
        ),
      ).toHaveLength(2);
    });

    it("sends every request on the IPC client, with a timeout", async () => {
      qualify(userA);

      await service.init();
      await flush();

      expect(AbortSignal.timeout).toHaveBeenCalledWith(AUTOTYPE_IPC_TIMEOUT_MS);
      expect(AbortSignal.timeout).toHaveBeenCalledTimes(3);
      expect(autotypeRequestSetEnabled).toHaveBeenCalledWith(ipcClient, false, timeoutSignal);
      expect(autotypeRequestSetKeyboardShortcut).toHaveBeenCalledWith(
        ipcClient,
        DEFAULT_KEYBOARD_SHORTCUT,
        timeoutSignal,
      );
      expect(autotypeRequestSetEnabled).toHaveBeenCalledWith(ipcClient, true, timeoutSignal);
    });

    it("logs each step through debug only, and never an account ID", async () => {
      qualify(userA);
      qualify(userB, ["Super", "K"]);
      (autotypeRequestSetEnabled as jest.Mock).mockRejectedValueOnce(new Error("timed out"));
      await service.init();
      await flush();
      await accountService.switchAccount(userB);
      await flush();

      expect(mockLogService.debug).toHaveBeenCalledWith(
        expect.stringContaining("[Autotype] state: asked main to"),
      );
      for (const method of [mockLogService.info, mockLogService.warning, mockLogService.error]) {
        expect(method).not.toHaveBeenCalledWith(expect.stringContaining("[Autotype]"));
      }
      const logged = JSON.stringify([
        mockLogService.debug.mock.calls,
        mockLogService.info.mock.calls,
        mockLogService.warning.mock.calls,
        mockLogService.error.mock.calls,
      ]);
      expect(logged).not.toContain(userA);
      expect(logged).not.toContain(userB);
    });
  });

  describe("setAutotypeEnabledState", () => {
    it("should update the given account's autotype enabled state", async () => {
      await service.setAutotypeEnabledState(true, userA);

      expect(enabledState(userA).nextMock).toHaveBeenCalledWith(true);
      expect(await firstValueFrom(enabledState(userA).state$)).toBe(true);
    });

    it("should not update if value has not changed", async () => {
      enabledState(userA).nextState(true);

      await service.setAutotypeEnabledState(true, userA);

      expect(enabledState(userA).nextMock).not.toHaveBeenCalled();
      expect(await firstValueFrom(enabledState(userA).state$)).toBe(true);
    });

    it("writes to the given account even while another account is active", async () => {
      await service.setAutotypeEnabledState(true, userB);

      expect(await firstValueFrom(enabledState(userB).state$)).toBe(true);
      expect(enabledState(userA).nextMock).not.toHaveBeenCalled();
    });

    it("does not change another account's value", async () => {
      enabledState(userB).nextState(false);

      await service.setAutotypeEnabledState(true, userA);

      expect(await firstValueFrom(enabledState(userB).state$)).toBe(false);
    });
  });

  describe("setAutotypeKeyboardShortcutState", () => {
    it("should update the given account's keyboard shortcut state", async () => {
      const newKeyboardShortcut = ["Control", "Alt", "A"];

      await service.setAutotypeKeyboardShortcutState(newKeyboardShortcut, userA);

      expect(keyboardShortcutState(userA).nextMock).toHaveBeenCalledWith(newKeyboardShortcut);
      expect(await firstValueFrom(service.autotypeKeyboardShortcut$)).toEqual(newKeyboardShortcut);
    });

    it("writes to the given account even while another account is active", async () => {
      const newKeyboardShortcut = ["Super", "K"];

      await service.setAutotypeKeyboardShortcutState(newKeyboardShortcut, userB);

      expect(await firstValueFrom(keyboardShortcutState(userB).state$)).toEqual(
        newKeyboardShortcut,
      );
      expect(keyboardShortcutState(userA).nextMock).not.toHaveBeenCalled();
      expect(await firstValueFrom(service.autotypeKeyboardShortcut$)).toEqual(
        DEFAULT_KEYBOARD_SHORTCUT,
      );
    });
  });

  describe("ngOnDestroy", () => {
    it("should complete destroy subject", () => {
      const destroySpy = jest.spyOn(service["destroy$"], "complete");

      service.ngOnDestroy();

      expect(destroySpy).toHaveBeenCalled();
    });
  });
});
