import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { DeviceType } from "@bitwarden/common/enums";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { PolicyId, UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { DialogRef, DialogService } from "@bitwarden/components";
import { BiometricStateService, BiometricsStatus, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { AutoUnlockService } from "@bitwarden/unlock";

import { SetPinComponent } from "../../../../auth/components/set-pin.component";
import { DesktopBiometricsService } from "../../../../key-management/biometrics/desktop.biometrics.service";
import { settingElementId } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";

import { SECURITY_SETTINGS_SECTIONS } from "./security-settings.sections";
import { UnlockSettingsSectionComponent } from "./unlock-settings-section.component";

const makePolicy = (enabled: boolean) =>
  new Policy({
    id: "policy-id" as PolicyId,
    organizationId: "org-id",
    type: PolicyType.RemoveUnlockWithPin,
    data: null,
    enabled,
    revisionDate: new Date().toISOString(),
  });

/** Lets pending promises, such as the reads in `ngOnInit`, settle. */
const flush = () => new Promise((resolve) => setTimeout(resolve));

const WINDOWS_AND_LINUX = [
  { platform: "Windows", device: DeviceType.WindowsDesktop },
  { platform: "Linux", device: DeviceType.LinuxDesktop },
];

describe("UnlockSettingsSectionComponent", () => {
  let component: UnlockSettingsSectionComponent;
  let fixture: ComponentFixture<UnlockSettingsSectionComponent>;

  const mockUserId = Utils.newGuid() as UserId;
  const accountService: FakeAccountService = mockAccountServiceWith(mockUserId);
  const vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();
  const biometricStateService = mock<BiometricStateService>();
  const policyService = mock<PolicyService>();
  const i18nService = mock<I18nService>();
  const pinServiceAbstraction = mock<PinServiceAbstraction>();
  const desktopBiometricsService = mock<DesktopBiometricsService>();
  const platformUtilsService = mock<PlatformUtilsService>();
  const logService = mock<LogService>();
  const validationService = mock<ValidationService>();
  const messagingService = mock<MessagingService>();
  const keyService = mock<KeyService>();
  const autoUnlockService = mock<AutoUnlockService>();
  const dialogService = mock<DialogService>();
  const userVerificationService = mock<UserVerificationService>();

  const mockUserKey = new SymmetricCryptoKey(new Uint8Array(64)) as UserKey;

  /** The component reads the device while it is constructed. */
  const createComponent = (device: DeviceType = DeviceType.MacOsDesktop) => {
    platformUtilsService.getDevice.mockReturnValue(device);
    fixture = TestBed.createComponent(UnlockSettingsSectionComponent);
    component = fixture.componentInstance;
  };

  /** Re-reads the stored state the test mocked, as a search would. */
  const refreshState = () => fixture.debugElement.injector.get(SettingsSearchRefresh).refresh();

  /** Initializes the component through change detection and renders the loaded state. */
  const render = async () => {
    refreshState();
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();
  };

  /** Applies a RemoveUnlockWithPin policy, re-emitting the account so the setup reads it. */
  const setPinPolicy = async (enabled: boolean) => {
    policyService.policiesByType$.mockReturnValue(of([makePolicy(enabled)]));
    const account = await firstValueFrom(accountService.activeAccount$);
    accountService.activeAccountSubject.next(account);
  };

  /** Whether the setting with `id` is shown. */
  const shown = (id: string): boolean => {
    const setting = fixture.debugElement.query(By.css(`#${settingElementId(id)}`));
    return setting != null && !setting.nativeElement.classList.contains("tw-hidden");
  };

  const form = () => (component as any).form;

  beforeEach(async () => {
    jest.resetAllMocks();

    i18nService.t.mockImplementation((key: string) => key);

    // Each component gets its own settings state, so its setup reads the device the test mocks.
    TestBed.overrideComponent(UnlockSettingsSectionComponent, {
      add: {
        providers: [
          SettingsSearchRefresh,
          SettingsStateService,
          {
            provide: SETTINGS_STATE_PAGES,
            useValue: [{ id: "security", sections: SECURITY_SETTINGS_SECTIONS }],
          },
        ],
      },
    });

    await TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: AutoUnlockService, useValue: autoUnlockService },
        { provide: BiometricStateService, useValue: biometricStateService },
        { provide: DesktopBiometricsService, useValue: desktopBiometricsService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: KeyService, useValue: keyService },
        { provide: LogService, useValue: logService },
        { provide: MessagingService, useValue: messagingService },
        { provide: PinServiceAbstraction, useValue: pinServiceAbstraction },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: PolicyService, useValue: policyService },
        { provide: UserVerificationService, useValue: userVerificationService },
        { provide: ValidationService, useValue: validationService },
        { provide: VaultTimeoutSettingsService, useValue: vaultTimeoutSettingsService },
      ],
    }).compileComponents();

    // Set before the component is created: toSignal() subscribes during construction.
    desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);
    vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(false);
    biometricStateService.promptAutomatically$.mockReturnValue(of(false));
    pinServiceAbstraction.isPinSet.mockResolvedValue(false);
    policyService.policiesByType$.mockReturnValue(of([null]));
    userVerificationService.hasMasterPassword.mockResolvedValue(false);
    keyService.userKey$.mockReturnValue(of(mockUserKey));

    createComponent();
  });

  describe("when a setting is toggled", () => {
    beforeEach(async () => {
      await render();
    });

    it("turns PIN unlock off", async () => {
      form().controls.pin.setValue(false);
      await flush();

      expect(pinServiceAbstraction.unsetPin).toHaveBeenCalledWith(mockUserId);
    });

    test.each([
      { value: true, lockType: "AfterFirstUnlock" },
      { value: false, lockType: "BeforeFirstUnlock" },
    ])(
      "sets the PIN lock type to $lockType when locking with the master password is $value",
      async ({ value, lockType }) => {
        form().controls.pinLockWithMasterPassword.setValue(value);
        await flush();

        expect(pinServiceAbstraction.setPinLockType).toHaveBeenCalledWith(lockType, mockUserId);
      },
    );

    it("reverts the PIN lock switch and shows the error when saving fails", async () => {
      const error = new Error("Test error");
      pinServiceAbstraction.setPinLockType.mockRejectedValue(error);

      form().controls.pinLockWithMasterPassword.setValue(true);
      await flush();

      expect(form().controls.pinLockWithMasterPassword.value).toBe(false);
      expect(validationService.showError).toHaveBeenCalledWith(error);
    });

    it("turns biometric unlock off", async () => {
      form().controls.biometric.setValue(false);
      await flush();

      expect(desktopBiometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(
        mockUserId,
      );
    });

    it("allows biometric unlock on app restart when the requirement is turned off", async () => {
      form().controls.requireMasterPasswordOnAppRestart.setValue(false);
      await flush();

      expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
        mockUserId,
        mockUserKey,
      );
    });
  });

  describe("unlock with PIN setting", () => {
    test.each([
      { policy: "not set", policyEnabled: undefined, pinSet: false, expected: true },
      { policy: "disabled", policyEnabled: false, pinSet: false, expected: true },
      { policy: "enabled", policyEnabled: true, pinSet: false, expected: false },
      { policy: "enabled", policyEnabled: true, pinSet: true, expected: true },
    ])(
      "is shown: $expected when the RemoveUnlockWithPin policy is $policy and a PIN is set: $pinSet",
      async ({ policyEnabled, pinSet, expected }) => {
        if (policyEnabled != null) {
          await setPinPolicy(policyEnabled);
        }
        pinServiceAbstraction.isPinSet.mockResolvedValue(pinSet);

        await render();

        expect(shown("unlockWithPin")).toBe(expected);
      },
    );
  });

  describe("with biometric unlock on", () => {
    beforeEach(() => {
      desktopBiometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
      vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
    });

    describe.each(WINDOWS_AND_LINUX)(
      "require master password on app restart setting on $platform",
      ({ device }) => {
        beforeEach(() => {
          createComponent(device);
        });

        const restartShown = () => shown("requireMasterPasswordOnAppRestart");

        it("is shown when the user has a master password", async () => {
          userVerificationService.hasMasterPassword.mockResolvedValue(true);

          await render();

          expect(restartShown()).toBe(true);
        });

        it("is shown when the user has a PIN but no master password", async () => {
          pinServiceAbstraction.isPinSet.mockResolvedValue(true);

          await render();

          expect(restartShown()).toBe(true);
        });

        it("is hidden when the user has neither a master password nor a PIN", async () => {
          await render();

          expect(restartShown()).toBe(false);
        });

        it("shows a warning callout while the requirement is off", async () => {
          userVerificationService.hasMasterPassword.mockResolvedValue(true);
          await render();
          const callout = () => fixture.debugElement.query(By.css("bit-callout[type='warning']"));
          expect(callout()).toBeNull();

          form().controls.requireMasterPasswordOnAppRestart.setValue(false);
          fixture.detectChanges();

          expect(callout().nativeElement.textContent).toContain(
            "requireMasterPasswordOnAppRestartWarningVfo1",
          );
        });
      },
    );
  });

  describe("lock PIN with master password on restart setting", () => {
    test.each([
      { pinSet: true, hasMasterPassword: true, expected: true },
      { pinSet: true, hasMasterPassword: false, expected: false },
      { pinSet: false, hasMasterPassword: true, expected: false },
    ])(
      "is shown: $expected when a PIN is set: $pinSet and the user has a master password: $hasMasterPassword",
      async ({ pinSet, hasMasterPassword, expected }) => {
        pinServiceAbstraction.isPinSet.mockResolvedValue(pinSet);
        userVerificationService.hasMasterPassword.mockResolvedValue(hasMasterPassword);

        await render();

        expect(shown("pinLockWithMasterPassword")).toBe(expected);
      },
    );

    test.each([
      { lockType: "AfterFirstUnlock", expected: true },
      { lockType: "BeforeFirstUnlock", expected: false },
    ] as const)(
      "is $expected when the PIN lock type is $lockType",
      async ({ lockType, expected }) => {
        pinServiceAbstraction.getPinLockType.mockResolvedValue(lockType);

        await render();

        expect(form().controls.pinLockWithMasterPassword.value).toBe(expected);
      },
    );
  });

  describe("shown settings", () => {
    it("shows the restart setting once turning biometric unlock on has saved", async () => {
      createComponent(DeviceType.WindowsDesktop);
      desktopBiometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
      desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
      desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
        BiometricsStatus.Available,
      );
      userVerificationService.hasMasterPassword.mockResolvedValue(true);
      await render();
      expect(shown("requireMasterPasswordOnAppRestart")).toBe(false);

      vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
      form().controls.biometric.setValue(true);
      await render();

      expect(shown("requireMasterPasswordOnAppRestart")).toBe(true);
    });

    it("shows biometric unlock once biometrics become available", async () => {
      jest.useFakeTimers();
      try {
        desktopBiometricsService.canEnableBiometricUnlock.mockResolvedValue(false);
        refreshState();
        fixture.detectChanges();
        await jest.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
        expect(shown("unlockWithBiometrics")).toBe(false);

        desktopBiometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
        await jest.advanceTimersByTimeAsync(1000);
        fixture.detectChanges();

        expect(shown("unlockWithBiometrics")).toBe(true);
      } finally {
        fixture.destroy();
        jest.useRealTimers();
      }
    });
  });

  describe("updatePinHandler", () => {
    test.each([
      {
        update: true,
        fail: (error: Error) =>
          jest.spyOn(SetPinComponent, "open").mockImplementation(() => {
            throw error;
          }),
      },
      {
        update: false,
        fail: (error: Error) => pinServiceAbstraction.unsetPin.mockRejectedValue(error),
      },
    ])(
      "reverts the switch and shows the error when turning PIN unlock to $update fails",
      async ({ update, fail }) => {
        const error = new Error("Test error");
        fail(error);

        await component.ngOnInit();
        await (component as any).updatePinHandler(update);

        expect(logService.error).toHaveBeenCalled();
        expect(form().controls.pin.value).toBe(!update);
        expect(validationService.showError).toHaveBeenCalledWith(error);
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      },
    );

    describe("when updating to true", () => {
      it("sets pin form control to false when the PIN dialog is cancelled", async () => {
        jest.spyOn(SetPinComponent, "open").mockReturnValue(null);

        await component.ngOnInit();
        await (component as any).updatePinHandler(true);

        expect(form().controls.pin.value).toBe(false);
        expect(pinServiceAbstraction.unsetPin).not.toHaveBeenCalled();
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });

      test.each([true, false])(
        "sets the pin form control to the dialog result %s",
        async (dialogResult) => {
          const mockDialogRef = {
            closed: of(dialogResult),
          } as DialogRef<boolean>;
          jest.spyOn(SetPinComponent, "open").mockReturnValue(mockDialogRef);

          await component.ngOnInit();
          await (component as any).updatePinHandler(true);

          expect(form().controls.pin.value).toBe(dialogResult);
          expect(pinServiceAbstraction.unsetPin).not.toHaveBeenCalled();
        },
      );

      it("shows the lock type the PIN dialog chose", async () => {
        jest.spyOn(SetPinComponent, "open").mockReturnValue({
          closed: of(true),
        } as DialogRef<boolean>);
        pinServiceAbstraction.getPinLockType.mockResolvedValue("AfterFirstUnlock");

        await component.ngOnInit();
        await (component as any).updatePinHandler(true);

        expect(form().controls.pinLockWithMasterPassword.value).toBe(true);
        expect(pinServiceAbstraction.setPinLockType).not.toHaveBeenCalled();
      });
    });

    describe("when updating to false", () => {
      /**
       * Turns off PIN for a user that only has biometric unlock left, the state that needs a
       * persistent biometric key. `overrides` changes one condition of that state.
       */
      const disablePin = async ({
        device = DeviceType.WindowsDesktop,
        supportsBiometric = true,
        requireMasterPasswordOnAppRestart = true,
        biometric = true,
        userHasMasterPassword = false,
      } = {}) => {
        createComponent(device);
        await component.ngOnInit();
        form().controls.requireMasterPasswordOnAppRestart.setValue(
          requireMasterPasswordOnAppRestart,
          { emitEvent: false },
        );
        form().controls.biometric.setValue(biometric, { emitEvent: false });
        (component as any).supportsBiometric.set(supportsBiometric);
        (component as any).userHasMasterPassword.set(userHasMasterPassword);

        await (component as any).updatePinHandler(false);
      };

      test.each(WINDOWS_AND_LINUX)(
        "enrolls a persistent biometric key on $platform so biometrics can unlock after a restart",
        async ({ device }) => {
          await disablePin({ device });

          expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
            mockUserId,
            mockUserKey,
          );
          expect(form().controls.requireMasterPasswordOnAppRestart.value).toBe(false);
          expect(form().controls.pin.value).toBe(false);
          expect(pinServiceAbstraction.unsetPin).toHaveBeenCalledWith(mockUserId);
          expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
        },
      );

      it("keeps the requirement when a persistent biometric key is already enrolled", async () => {
        desktopBiometricsService.hasPersistentKey.mockResolvedValue(true);

        await disablePin();

        expect(desktopBiometricsService.enrollPersistent).not.toHaveBeenCalled();
        expect(form().controls.requireMasterPasswordOnAppRestart.value).toBe(true);
        expect(pinServiceAbstraction.unsetPin).toHaveBeenCalledWith(mockUserId);
      });

      test.each([
        { condition: "on macOS", overrides: { device: DeviceType.MacOsDesktop } },
        { condition: "when biometrics are not supported", overrides: { supportsBiometric: false } },
        {
          condition: "when the restart requirement is off",
          overrides: { requireMasterPasswordOnAppRestart: false },
        },
        { condition: "when biometric unlock is off", overrides: { biometric: false } },
        {
          condition: "when the user has a master password",
          overrides: { userHasMasterPassword: true },
        },
      ])("does not enroll a persistent biometric key $condition", async ({ overrides }) => {
        await disablePin(overrides);

        expect(desktopBiometricsService.enrollPersistent).not.toHaveBeenCalled();
        expect(pinServiceAbstraction.unsetPin).toHaveBeenCalledWith(mockUserId);
      });
    });
  });

  describe("updateBiometricHandler", () => {
    describe("when updating to false", () => {
      it("turns biometric unlock off and deletes the stored biometric unlock key", async () => {
        await component.ngOnInit();

        await (component as any).updateBiometricHandler(false);

        expect(form().controls.biometric.value).toBe(false);
        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
          false,
          mockUserId,
        );
        expect(desktopBiometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(
          mockUserId,
        );
        expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });
    });

    describe("when updating to true", () => {
      /** Creates the component for `device` when given, then initializes it with biometric support. */
      const initWithBiometricSupport = async (device?: DeviceType) => {
        if (device != null) {
          createComponent(device);
        }
        await component.ngOnInit();
        (component as any).supportsBiometric.set(true);
      };

      beforeEach(async () => {
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
        desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
          BiometricsStatus.Available,
        );
        await initWithBiometricSupport();
      });

      it("turns biometric unlock off when biometrics are not supported", async () => {
        (component as any).supportsBiometric.set(false);
        await (component as any).updateBiometricHandler(true);

        expect(form().controls.biometric.value).toBe(false);
        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
          false,
          mockUserId,
        );
        expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalled();
      });

      test.each([true, false])(
        `launches a dialog and exits when manual setup is needed, dialog result is %s`,
        async (dialogResult) => {
          dialogService.openSimpleDialog.mockResolvedValue(dialogResult);
          desktopBiometricsService.getBiometricsStatus.mockResolvedValue(
            BiometricsStatus.ManualSetupNeeded,
          );

          await (component as any).updateBiometricHandler(true);

          expect(biometricStateService.setBiometricUnlockEnabled).not.toHaveBeenCalled();
          expect(autoUnlockService.refreshAutoUnlockKey).not.toHaveBeenCalled();
          expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");

          if (dialogResult) {
            expect(platformUtilsService.launchUri).toHaveBeenCalledWith(
              "https://bitwarden.com/help/biometrics/",
            );
          } else {
            expect(platformUtilsService.launchUri).not.toHaveBeenCalled();
          }
        },
      );

      it("sets up biometrics when auto setup is needed", async () => {
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(
          BiometricsStatus.AutoSetupNeeded,
        );

        await (component as any).updateBiometricHandler(true);

        expect(desktopBiometricsService.setupBiometrics).toHaveBeenCalled();
        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
          true,
          mockUserId,
        );
        expect(form().controls.biometric.value).toBe(true);
        expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
        expect(desktopBiometricsService.setBiometricProtectedUnlockKeyForUser).toHaveBeenCalledWith(
          mockUserId,
          mockUserKey,
        );
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });

      it("disables biometric unlock and shows the error when storing the key fails", async () => {
        const error = new Error("Keychain unavailable");
        desktopBiometricsService.setBiometricProtectedUnlockKeyForUser.mockRejectedValue(error);

        await (component as any).updateBiometricHandler(true);

        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
          false,
          mockUserId,
        );
        expect(form().controls.biometric.value).toBe(false);
        expect(logService.error).toHaveBeenCalled();
        expect(validationService.showError).toHaveBeenCalledWith(error);
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });

      test.each([BiometricsStatus.UnlockNeeded, BiometricsStatus.HardwareUnavailable])(
        `disables biometric when biometrics status check for the user returns %s`,
        async (status) => {
          desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(status);

          await (component as any).updateBiometricHandler(true);

          expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
          expect(form().controls.biometric.value).toBe(false);
          expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
            true,
            mockUserId,
          );
          expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledTimes(2);
          expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
            false,
            mockUserId,
          );
        },
      );

      describe("on macOS", () => {
        // Touch ID always persists the key, so the enrolled key id must be recorded.
        it("enrolls the persistent biometric key", async () => {
          await (component as any).updateBiometricHandler(true);

          expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
            mockUserId,
            mockUserKey,
          );
          expect(form().controls.biometric.value).toBe(true);
        });

        // The key stored before enrollment still unlocks, so a failed enrollment is not fatal.
        it("keeps biometric unlock enabled when enrollment fails", async () => {
          const enrollmentError = new Error("Touch ID unavailable");
          desktopBiometricsService.enrollPersistent.mockRejectedValue(enrollmentError);

          await (component as any).updateBiometricHandler(true);

          expect(validationService.showError).toHaveBeenCalledWith(enrollmentError);
          expect(biometricStateService.setBiometricUnlockEnabled).not.toHaveBeenCalledWith(
            false,
            mockUserId,
          );
          expect(form().controls.biometric.value).toBe(true);
        });
      });

      describe.each(WINDOWS_AND_LINUX)("on $platform", ({ device }) => {
        beforeEach(async () => {
          await initWithBiometricSupport(device);
        });

        it("turns off the automatic biometric prompt", async () => {
          await (component as any).updateBiometricHandler(true);

          expect(form().controls.autoPromptBiometrics.value).toBe(false);
          expect(biometricStateService.setPromptAutomatically).toHaveBeenCalledWith(
            false,
            mockUserId,
          );
          expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
            true,
            mockUserId,
          );
          expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
          expect(form().controls.biometric.value).toBe(true);
        });

        it("allows biometric unlock on app restart when the user has neither a master password nor a PIN", async () => {
          (component as any).userHasMasterPassword.set(false);
          (component as any).userHasPinSet.set(false);

          await (component as any).updateBiometricHandler(true);

          expect((component as any).showRestartWarning()).toBe(true);
          expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
            mockUserId,
            mockUserKey,
          );
          expect(form().controls.requireMasterPasswordOnAppRestart.value).toBe(false);
          expect(form().controls.biometric.value).toBe(true);
        });

        // A failed persistent enrollment (e.g. a cancelled Windows Hello prompt) must not skip
        // storing the session biometric key, nor the validation that reverts the enabled flag.
        it("still stores the biometric unlock key when persistent enrollment fails", async () => {
          const enrollmentError = new Error("Windows Hello cancelled");
          (component as any).userHasMasterPassword.set(false);
          (component as any).userHasPinSet.set(false);
          desktopBiometricsService.enrollPersistent.mockRejectedValue(enrollmentError);

          await (component as any).updateBiometricHandler(true);

          expect(validationService.showError).toHaveBeenCalledWith(enrollmentError);
          expect(
            desktopBiometricsService.setBiometricProtectedUnlockKeyForUser,
          ).toHaveBeenCalledWith(mockUserId, mockUserKey);
          expect(form().controls.requireMasterPasswordOnAppRestart.value).toBe(true);
          expect(form().controls.biometric.value).toBe(true);
        });

        it("disables biometric unlock when persistent enrollment fails and the key is unusable", async () => {
          (component as any).userHasMasterPassword.set(false);
          (component as any).userHasPinSet.set(false);
          desktopBiometricsService.enrollPersistent.mockRejectedValue(
            new Error("Windows Hello cancelled"),
          );
          desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
            BiometricsStatus.UnlockNeeded,
          );

          await (component as any).updateBiometricHandler(true);

          expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
            false,
            mockUserId,
          );
          expect(form().controls.biometric.value).toBe(false);
        });

        test.each([
          [true, true],
          [true, false],
          [false, true],
        ])(
          "requires the master password or PIN on app restart when userHasMasterPassword is %s and userHasPinSet is %s",
          async (userHasMasterPassword, userHasPinSet) => {
            (component as any).userHasMasterPassword.set(userHasMasterPassword);
            (component as any).userHasPinSet.set(userHasPinSet);

            await (component as any).updateBiometricHandler(true);

            expect(desktopBiometricsService.enrollPersistent).not.toHaveBeenCalled();
            expect(form().controls.requireMasterPasswordOnAppRestart.value).toBe(true);
            expect(desktopBiometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(
              mockUserId,
            );
            expect(
              desktopBiometricsService.setBiometricProtectedUnlockKeyForUser,
            ).toHaveBeenCalledWith(mockUserId, mockUserKey);
            expect(form().controls.biometric.value).toBe(true);
          },
        );

        // The status check fails while the key is deleted, which unchecks the box (PM-45438).
        it("checks the biometrics status only after the key is deleted and stored again", async () => {
          (component as any).userHasMasterPassword.set(true);
          let resolveDelete!: () => void;
          desktopBiometricsService.deleteBiometricUnlockKeyForUser.mockReturnValue(
            new Promise((resolve) => (resolveDelete = resolve)),
          );

          const update = (component as any).updateBiometricHandler(true);
          await flush();

          expect(desktopBiometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(
            mockUserId,
          );
          expect(desktopBiometricsService.getBiometricsStatusForUser).not.toHaveBeenCalled();

          resolveDelete();
          await update;

          const [lastStoreOrder] =
            desktopBiometricsService.setBiometricProtectedUnlockKeyForUser.mock.invocationCallOrder.slice(
              -1,
            );
          const [statusCheckOrder] =
            desktopBiometricsService.getBiometricsStatusForUser.mock.invocationCallOrder;
          expect(statusCheckOrder).toBeGreaterThan(lastStoreOrder);
          expect(form().controls.biometric.value).toBe(true);
        });
      });
    });
  });

  describe("updateRequireMasterPasswordOnAppRestartHandler", () => {
    test.each([
      {
        update: true,
        fail: (error: Error) =>
          desktopBiometricsService.deleteBiometricUnlockKeyForUser.mockRejectedValue(error),
      },
      {
        update: false,
        fail: (error: Error) => desktopBiometricsService.enrollPersistent.mockRejectedValue(error),
      },
    ])(
      "shows the error when turning the requirement to $update fails",
      async ({ update, fail }) => {
        const error = new Error("Test error");
        fail(error);

        await component.ngOnInit();
        await (component as any).updateRequireMasterPasswordOnAppRestartHandler(update);

        expect(logService.error).toHaveBeenCalled();
        expect(validationService.showError).toHaveBeenCalledWith(error);
      },
    );

    describe("when updating to true", () => {
      it("deletes the biometric unlock key and stores it again", async () => {
        await component.ngOnInit();
        await (component as any).updateRequireMasterPasswordOnAppRestartHandler(true);

        expect(keyService.userKey$).toHaveBeenCalledWith(mockUserId);
        expect(desktopBiometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(
          mockUserId,
        );
        expect(desktopBiometricsService.setBiometricProtectedUnlockKeyForUser).toHaveBeenCalledWith(
          mockUserId,
          mockUserKey,
        );
      });
    });

    describe("when updating to false", () => {
      it("enrolls a persistent biometric key when none is enrolled", async () => {
        await component.ngOnInit();
        await (component as any).updateRequireMasterPasswordOnAppRestartHandler(false);

        expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
          mockUserId,
          mockUserKey,
        );
        expect(form().controls.requireMasterPasswordOnAppRestart.value).toBe(false);
      });

      it("does not enroll a persistent biometric key when one is already enrolled", async () => {
        desktopBiometricsService.hasPersistentKey.mockResolvedValue(true);
        await component.ngOnInit();

        await (component as any).updateRequireMasterPasswordOnAppRestartHandler(false);

        expect(desktopBiometricsService.enrollPersistent).not.toHaveBeenCalled();
        expect(keyService.userKey$).not.toHaveBeenCalled();
      });
    });
  });
});
