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
import { DialogRef, DialogService } from "@bitwarden/components";

import { SetPinComponent } from "../../../../auth/components/set-pin.component";
import {
  BiometricUnlockSettings,
  BiometricUnlockSettingsService,
} from "../../../../key-management/biometrics/biometric-unlock-settings.service";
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
  const policyService = mock<PolicyService>();
  const i18nService = mock<I18nService>();
  const pinServiceAbstraction = mock<PinServiceAbstraction>();
  const desktopBiometricsService = mock<DesktopBiometricsService>();
  const platformUtilsService = mock<PlatformUtilsService>();
  const logService = mock<LogService>();
  const validationService = mock<ValidationService>();
  const messagingService = mock<MessagingService>();
  const biometricUnlockSettings = mock<BiometricUnlockSettingsService>();
  const dialogService = mock<DialogService>();
  const userVerificationService = mock<UserVerificationService>();

  /** The section's setup reads the device when the component is created. */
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

  const storedBiometricSettings = (settings: Partial<BiometricUnlockSettings> = {}) => ({
    biometric: false,
    requireMasterPasswordOnAppRestart: true,
    autoPromptBiometrics: false,
    ...settings,
  });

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
        { provide: DesktopBiometricsService, useValue: desktopBiometricsService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: BiometricUnlockSettingsService, useValue: biometricUnlockSettings },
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
    vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(false);
    desktopBiometricsService.canEnableBiometricUnlock.mockResolvedValue(false);
    pinServiceAbstraction.isPinSet.mockResolvedValue(false);
    policyService.policiesByType$.mockReturnValue(of([null]));
    userVerificationService.hasMasterPassword.mockResolvedValue(false);
    biometricUnlockSettings.getSettings.mockResolvedValue(storedBiometricSettings());

    createComponent();
  });

  describe("unlock with PIN setting", () => {
    it.each([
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
    it.each([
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

    it.each([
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
      biometricUnlockSettings.setUpIfNeeded.mockResolvedValue("ready");
      biometricUnlockSettings.enable.mockImplementation(async () => {
        vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
      });
      userVerificationService.hasMasterPassword.mockResolvedValue(true);
      await render();
      expect(shown("requireMasterPasswordOnAppRestart")).toBe(false);

      form().controls.biometric.setValue(true);
      await render();

      expect(shown("requireMasterPasswordOnAppRestart")).toBe(true);
    });

    it("shows biometric unlock once biometrics become available", async () => {
      jest.useFakeTimers();
      try {
        desktopBiometricsService.canEnableBiometricUnlock.mockResolvedValue(false);
        // Created under fake timers, so they drive the polling.
        createComponent();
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

  describe("loading", () => {
    it("shows the stored settings", async () => {
      pinServiceAbstraction.isPinSet.mockResolvedValue(true);
      pinServiceAbstraction.getPinLockType.mockResolvedValue("AfterFirstUnlock");
      biometricUnlockSettings.getSettings.mockResolvedValue(
        storedBiometricSettings({
          biometric: true,
          requireMasterPasswordOnAppRestart: false,
          autoPromptBiometrics: true,
        }),
      );

      await render();

      expect(form().getRawValue()).toEqual({
        pin: true,
        pinLockWithMasterPassword: true,
        biometric: true,
        requireMasterPasswordOnAppRestart: false,
        autoPromptBiometrics: true,
      });
      expect((component as any).showRestartWarning()).toBe(true);
      expect(biometricUnlockSettings.getSettings).toHaveBeenCalledWith(mockUserId);
    });
  });

  describe("saving", () => {
    beforeEach(async () => {
      await render();
    });

    /** Changes the switch and lets the save and the reload finish. */
    const toggle = async (control: string, value: boolean) => {
      form().controls[control].setValue(value);
      await flush();
    };

    it.each([
      { control: "pin", value: false },
      { control: "pinLockWithMasterPassword", value: true },
      { control: "biometric", value: false },
      { control: "requireMasterPasswordOnAppRestart", value: false },
      { control: "autoPromptBiometrics", value: true },
    ])("reloads the switches and redraws the menu after $control changes", async (change) => {
      biometricUnlockSettings.getSettings.mockClear();

      await toggle(change.control, change.value);

      expect(biometricUnlockSettings.getSettings).toHaveBeenCalledTimes(1);
      expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
    });

    it("keeps saving changes after reading the switches back fails", async () => {
      biometricUnlockSettings.getSettings.mockRejectedValueOnce(new Error("unavailable"));
      await toggle("autoPromptBiometrics", true);
      expect(logService.error).toHaveBeenCalled();

      await toggle("autoPromptBiometrics", false);

      expect(biometricUnlockSettings.setAutoPrompt).toHaveBeenLastCalledWith(mockUserId, false);
    });

    it("shows the stored value and the error when a save fails", async () => {
      const error = new Error("Test error");
      pinServiceAbstraction.setPinLockType.mockRejectedValue(error);
      pinServiceAbstraction.getPinLockType.mockResolvedValue("BeforeFirstUnlock");

      await toggle("pinLockWithMasterPassword", true);

      expect(form().controls.pinLockWithMasterPassword.value).toBe(false);
      expect(validationService.showError).toHaveBeenCalledWith(error);
      expect(logService.error).toHaveBeenCalled();
    });

    describe("unlock with PIN", () => {
      it("opens the PIN dialog and shows the stored result", async () => {
        jest.spyOn(SetPinComponent, "open").mockReturnValue({
          closed: of(true),
        } as DialogRef<boolean>);
        pinServiceAbstraction.isPinSet.mockResolvedValue(true);
        pinServiceAbstraction.getPinLockType.mockResolvedValue("AfterFirstUnlock");

        await toggle("pin", true);

        expect(SetPinComponent.open).toHaveBeenCalledWith(dialogService);
        expect(form().controls.pin.value).toBe(true);
        expect(form().controls.pinLockWithMasterPassword.value).toBe(true);
        expect(pinServiceAbstraction.unsetPin).not.toHaveBeenCalled();
      });

      it("turns back off when the PIN dialog doesn't open", async () => {
        jest.spyOn(SetPinComponent, "open").mockReturnValue(null);

        await toggle("pin", true);

        expect(form().controls.pin.value).toBe(false);
      });

      it("lets biometrics take over unlocking after a restart before removing the PIN", async () => {
        pinServiceAbstraction.isPinSet.mockResolvedValue(true);
        await render();
        const calls: string[] = [];
        biometricUnlockSettings.allowUnlockAfterRestartWithoutPin.mockImplementation(async () => {
          calls.push("allow");
        });
        pinServiceAbstraction.unsetPin.mockImplementation(async () => {
          calls.push("unset");
        });

        await toggle("pin", false);

        expect(calls).toEqual(["allow", "unset"]);
        expect(biometricUnlockSettings.allowUnlockAfterRestartWithoutPin).toHaveBeenCalledWith(
          mockUserId,
        );
      });

      it("keeps the PIN and shows the error when biometrics can't take over", async () => {
        pinServiceAbstraction.isPinSet.mockResolvedValue(true);
        await render();
        const error = new Error("Enrollment cancelled");
        biometricUnlockSettings.allowUnlockAfterRestartWithoutPin.mockRejectedValue(error);

        await toggle("pin", false);

        expect(pinServiceAbstraction.unsetPin).not.toHaveBeenCalled();
        expect(form().controls.pin.value).toBe(true);
        expect(validationService.showError).toHaveBeenCalledWith(error);
      });

      it.each([
        { value: true, lockType: "AfterFirstUnlock" },
        { value: false, lockType: "BeforeFirstUnlock" },
      ])(
        "sets the PIN lock type to $lockType when locking with the master password is $value",
        async ({ value, lockType }) => {
          form().controls.pinLockWithMasterPassword.setValue(!value, { emitEvent: false });

          await toggle("pinLockWithMasterPassword", value);

          expect(pinServiceAbstraction.setPinLockType).toHaveBeenCalledWith(lockType, mockUserId);
        },
      );
    });

    describe("unlock with biometrics", () => {
      it("turns biometric unlock off", async () => {
        form().controls.biometric.setValue(true, { emitEvent: false });

        await toggle("biometric", false);

        expect(biometricUnlockSettings.disable).toHaveBeenCalledWith(mockUserId);
      });

      it("shows the stored state and the error when turning biometric unlock on partly fails", async () => {
        const error = new Error("Enrollment cancelled");
        biometricUnlockSettings.setUpIfNeeded.mockResolvedValue("ready");
        biometricUnlockSettings.enable.mockRejectedValue(error);
        biometricUnlockSettings.getSettings.mockResolvedValue(
          storedBiometricSettings({ biometric: true }),
        );

        await toggle("biometric", true);

        expect(biometricUnlockSettings.enable).toHaveBeenCalledWith(mockUserId);
        expect(form().controls.biometric.value).toBe(true);
        expect(validationService.showError).toHaveBeenCalledWith(error);
      });

      it.each([true, false])(
        "offers the setup guide instead when manual setup is needed, confirmed: %s",
        async (confirmed) => {
          biometricUnlockSettings.setUpIfNeeded.mockResolvedValue("manualSetupNeeded");
          dialogService.openSimpleDialog.mockResolvedValue(confirmed);

          await toggle("biometric", true);

          expect(biometricUnlockSettings.enable).not.toHaveBeenCalled();
          expect(platformUtilsService.launchUri).toHaveBeenCalledTimes(confirmed ? 1 : 0);
          expect(form().controls.biometric.value).toBe(false);
        },
      );
    });

    describe("require master password on app restart", () => {
      it.each([true, false])("saves %s", async (required) => {
        form().controls.requireMasterPasswordOnAppRestart.setValue(!required, {
          emitEvent: false,
        });

        await toggle("requireMasterPasswordOnAppRestart", required);

        expect(biometricUnlockSettings.setRequireMasterPasswordOnAppRestart).toHaveBeenCalledWith(
          mockUserId,
          required,
        );
      });

      it("stays on and shows the error when biometrics can't unlock after a restart", async () => {
        const error = new Error("Enrollment cancelled");
        biometricUnlockSettings.setRequireMasterPasswordOnAppRestart.mockRejectedValue(error);

        await toggle("requireMasterPasswordOnAppRestart", false);

        expect(form().controls.requireMasterPasswordOnAppRestart.value).toBe(true);
        expect((component as any).showRestartWarning()).toBe(false);
        expect(validationService.showError).toHaveBeenCalledWith(error);
      });
    });

    it("saves the automatic biometric prompt", async () => {
      await toggle("autoPromptBiometrics", true);

      expect(biometricUnlockSettings.setAutoPrompt).toHaveBeenCalledWith(mockUserId, true);
    });
  });
});
