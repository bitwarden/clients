import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Observable, of, throwError } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { StateProvider } from "@bitwarden/common/platform/state";
import { FakeAccountService, FakeStateProvider, mockAccountInfoWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { LogService } from "@bitwarden/logging";

import { DEFAULT_KEYBOARD_SHORTCUT } from "../models/main-autotype-keyboard-shortcut";

import { DesktopAutotypeGaPolicyService } from "./desktop-autotype-ga-policy.service";
import {
  AUTOTYPE_GA_ENABLED,
  AUTOTYPE_GA_KEYBOARD_SHORTCUT,
  DesktopAutotypeService,
} from "./desktop-autotype.service";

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

  let gaPolicySubjects: Map<UserId, BehaviorSubject<boolean | null>>;
  let gaPolicyShortcutSubjects: Map<UserId, BehaviorSubject<string[] | null>>;
  let activeAccountStatusSubject: BehaviorSubject<AuthenticationStatus>;
  let hasPremiumSubject: BehaviorSubject<boolean>;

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

  // The Autotype feature flags must be mocked independently of one another: the service
  // resolves its gate through `autotypeFeatureFlagState$`, which reads both the MVP and the
  // GA flag and defaults to `Off` when both are on. A single shared mock value would make
  // the `Ga` state unreachable.
  function mockAutotypeFlags(mvpEnabled: boolean, gaEnabled: boolean) {
    mockConfigService.getFeatureFlag$.mockImplementation((flag) => {
      if (flag === FeatureFlag.WindowsDesktopAutotypeGA) {
        return of(gaEnabled);
      }
      if (flag === FeatureFlag.WindowsDesktopAutotype) {
        return of(mvpEnabled);
      }
      throw new Error(`Unexpected feature flag requested in test: ${flag}`);
    });
  }

  beforeEach(async () => {
    gaPolicySubjects = new Map();
    gaPolicyShortcutSubjects = new Map();
    activeAccountStatusSubject = new BehaviorSubject<AuthenticationStatus>(
      AuthenticationStatus.Unlocked,
    );
    hasPremiumSubject = new BehaviorSubject<boolean>(true);

    accountService = new FakeAccountService({
      [userA]: mockAccountInfoWith({ email: "a@bitwarden.com", name: "User A" }),
      [userB]: mockAccountInfoWith({ email: "b@bitwarden.com", name: "User B" }),
    });
    await accountService.switchAccount(userA);
    stateProvider = new FakeStateProvider(accountService);

    mockAuthService = mock<AuthService>();
    mockAuthService.activeAccountStatus$ = activeAccountStatusSubject.asObservable();

    mockCipherService = mock<CipherService>();

    mockConfigService = mock<ConfigService>();
    mockAutotypeFlags(false, false);

    mockPlatformUtilsService = mock<PlatformUtilsService>();
    mockPlatformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);

    mockBillingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    mockBillingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(
      hasPremiumSubject.asObservable(),
    );

    mockDesktopAutotypeGaPolicyService = mock<DesktopAutotypeGaPolicyService>();
    mockDesktopAutotypeGaPolicyService.autotypeGaDefaultSettingFor$.mockImplementation((userId) =>
      gaPolicyFor(userId).asObservable(),
    );
    mockDesktopAutotypeGaPolicyService.autotypeGaDefaultKeyboardShortcutFor$.mockImplementation(
      (userId) => gaPolicyShortcutFor(userId).asObservable(),
    );

    mockLogService = mock<LogService>();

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
      ],
    });

    service = TestBed.inject(DesktopAutotypeService);
  });

  afterEach(() => {
    service.ngOnDestroy();
    jest.clearAllMocks();
  });

  describe("constructor", () => {
    it("should create the service", () => {
      expect(service).toBeTruthy();
    });

    it("should initialize observables", () => {
      expect(service.autotypeEnabledUserSetting$).toBeDefined();
      expect(service.autotypeKeyboardShortcut$).toBeDefined();
    });
  });

  describe("autotypeFeatureEnabled$", () => {
    it("should emit false when both flags are off", async () => {
      mockAutotypeFlags(false, false);
      enabledState(userA).nextState(true);

      const enabled = await firstValueFrom(service["autotypeFeatureEnabled$"]);

      expect(enabled).toBe(false);
    });

    it("should emit true when the GA flag alone is enabled", async () => {
      mockAutotypeFlags(false, true);
      enabledState(userA).nextState(true);

      const enabled = await firstValueFrom(service["autotypeFeatureEnabled$"]);

      expect(enabled).toBe(true);
    });

    it("should emit false when both the MVP and GA flags are enabled", async () => {
      mockAutotypeFlags(true, true); // dual-flag-on resolves to `Off`
      enabledState(userA).nextState(true);

      const enabled = await firstValueFrom(service["autotypeFeatureEnabled$"]);

      expect(enabled).toBe(false);
    });

    it("should emit false when only the MVP flag is enabled", async () => {
      mockAutotypeFlags(true, false);
      enabledState(userA).nextState(true);

      const enabled = await firstValueFrom(service["autotypeFeatureEnabled$"]);

      expect(enabled).toBe(false);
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

    it("does nothing on devices other than Windows", async () => {
      mockPlatformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);
      gaPolicyFor(userA).next(true);
      gaPolicyShortcutFor(userA).next(["Super", "K"]);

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
