import { Signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { DeviceType } from "@bitwarden/common/enums";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { PolicyId, UserId } from "@bitwarden/common/types/guid";

import { DesktopBiometricsService } from "../../../../key-management/biometrics/desktop.biometrics.service";
import { SettingOverrides } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";

import { SECURITY_SETTINGS_SECTIONS } from "./security-settings.sections";

const makePolicy = (enabled: boolean) =>
  new Policy({
    id: "policy-id" as PolicyId,
    organizationId: "org-id",
    type: PolicyType.RemoveUnlockWithPin,
    data: null,
    enabled,
    revisionDate: new Date().toISOString(),
  });

/** Lets pending promises and the reads they start settle. */
const flush = () => new Promise((resolve) => setTimeout(resolve));

const section = SECURITY_SETTINGS_SECTIONS.find((s) => s.id === "unlock")!;

describe("Security settings", () => {
  const userId = "user-id" as UserId;

  let biometricsService: MockProxy<DesktopBiometricsService>;
  let logService: MockProxy<LogService>;
  let pinService: MockProxy<PinServiceAbstraction>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let policyService: MockProxy<PolicyService>;
  let userVerificationService: MockProxy<UserVerificationService>;
  let vaultTimeoutSettingsService: MockProxy<VaultTimeoutSettingsService>;

  beforeEach(() => {
    biometricsService = mock<DesktopBiometricsService>();
    logService = mock<LogService>();
    pinService = mock<PinServiceAbstraction>();
    platformUtilsService = mock<PlatformUtilsService>();
    policyService = mock<PolicyService>();
    userVerificationService = mock<UserVerificationService>();
    vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();

    platformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);
    policyService.policiesByType$.mockReturnValue(of([]));
    biometricsService.canEnableBiometricUnlock.mockResolvedValue(false);
    pinService.isPinSet.mockResolvedValue(false);
    vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(false);
    userVerificationService.hasMasterPassword.mockResolvedValue(true);

    TestBed.configureTestingModule({
      providers: [
        SettingsStateService,
        { provide: SETTINGS_STATE_PAGES, useValue: [] },
        SettingsSearchRefresh,
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: DesktopBiometricsService, useValue: biometricsService },
        { provide: LogService, useValue: logService },
        { provide: PinServiceAbstraction, useValue: pinService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: PolicyService, useValue: policyService },
        { provide: UserVerificationService, useValue: userVerificationService },
        { provide: VaultTimeoutSettingsService, useValue: vaultTimeoutSettingsService },
      ],
    });
  });

  const searchSetup = (): Readonly<Record<string, SettingOverrides>> =>
    TestBed.runInInjectionContext(() => section.setup!());

  /** Returns a getter for an override's current value. */
  const latest =
    <T>(value: Signal<T> | undefined): (() => T | undefined) =>
    () =>
      value?.();

  const refresh = async () => {
    TestBed.inject(SettingsSearchRefresh).refresh();
    await flush();
  };

  describe("setup", () => {
    it("re-reads the stored state on each refresh", async () => {
      searchSetup();
      await flush();
      expect(pinService.isPinSet).toHaveBeenCalledTimes(1);

      await refresh();

      expect(pinService.isPinSet).toHaveBeenCalledTimes(2);
      expect(pinService.isPinSet).toHaveBeenLastCalledWith(userId);
      expect(biometricsService.canEnableBiometricUnlock).toHaveBeenCalledTimes(2);
      expect(vaultTimeoutSettingsService.isBiometricLockSet).toHaveBeenCalledTimes(2);
      expect(userVerificationService.hasMasterPassword).toHaveBeenCalledTimes(2);
    });

    it("hides PIN unlock when the policy removes it and no PIN is set", async () => {
      policyService.policiesByType$.mockReturnValue(of([makePolicy(true)]));
      const pinVisible = latest(searchSetup()["unlockWithPin"].visible);
      await flush();
      expect(pinVisible()).toBe(false);

      pinService.isPinSet.mockResolvedValue(true);
      await refresh();

      expect(pinVisible()).toBe(true);
    });

    it("shows the PIN restart lock once a PIN is set, for a user with a master password", async () => {
      userVerificationService.hasMasterPassword.mockResolvedValue(true);
      const lockVisible = latest(searchSetup()["pinLockWithMasterPassword"].visible);
      await flush();
      expect(lockVisible()).toBe(false);

      pinService.isPinSet.mockResolvedValue(true);
      await refresh();

      expect(lockVisible()).toBe(true);
    });

    it("shows biometric settings only once a refresh finds biometrics are supported", async () => {
      vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
      const bindings = searchSetup();
      const biometricsVisible = latest(bindings["unlockWithBiometrics"].visible);
      const autoPromptVisible = latest(bindings["autoPromptBiometrics"].visible);
      const restartVisible = latest(bindings["requireMasterPasswordOnAppRestart"].visible);
      await flush();
      expect(biometricsVisible()).toBe(false);
      expect(autoPromptVisible()).toBe(false);

      biometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
      await refresh();

      expect(biometricsVisible()).toBe(true);
      expect(autoPromptVisible()).toBe(true);
      expect(restartVisible()).toBe(false);
    });

    it("shows require master password on restart on Windows with biometric unlock on", async () => {
      platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);
      biometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
      vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
      const bindings = searchSetup();
      const restartVisible = latest(bindings["requireMasterPasswordOnAppRestart"].visible);
      const autoPromptVisible = latest(bindings["autoPromptBiometrics"].visible);
      await flush();

      expect(restartVisible()).toBe(true);
      expect(autoPromptVisible()).toBe(false);
    });

    it("keeps the last state and logs the error when a refresh fails", async () => {
      policyService.policiesByType$.mockReturnValue(of([makePolicy(true)]));
      pinService.isPinSet.mockResolvedValue(true);
      const pinVisible = latest(searchSetup()["unlockWithPin"].visible);
      await flush();
      expect(pinVisible()).toBe(true);

      const error = new Error("unavailable");
      pinService.isPinSet.mockRejectedValue(error);
      await refresh();

      expect(pinVisible()).toBe(true);
      expect(logService.error).toHaveBeenCalledWith(expect.any(String), error);

      pinService.isPinSet.mockResolvedValue(false);
      await refresh();

      expect(pinVisible()).toBe(false);
    });

    it("labels the restart setting without waiting for a refresh", () => {
      const policies$ = new BehaviorSubject<Policy[]>([]);
      policyService.policiesByType$.mockReturnValue(policies$);
      // A read that never settles shows the label does not depend on the stored state.
      biometricsService.canEnableBiometricUnlock.mockReturnValue(new Promise(() => {}));
      const labelKey = latest(searchSetup()["requireMasterPasswordOnAppRestart"].labelKey);
      expect(labelKey()).toBe("requireMasterPasswordOrPinOnAppRestart");

      policies$.next([makePolicy(true)]);

      expect(labelKey()).toBe("requireMasterPasswordOnAppRestart");
    });

    it.each([
      [DeviceType.MacOsDesktop, "unlockWithTouchId"],
      [DeviceType.WindowsDesktop, "unlockWithWindowsHello"],
      [DeviceType.LinuxDesktop, "unlockWithPolkit"],
    ])("labels biometric unlock with the platform's mechanism on %s", (device, labelKey) => {
      platformUtilsService.getDevice.mockReturnValue(device);

      const biometricLabelKey = latest(searchSetup()["unlockWithBiometrics"].labelKey);

      expect(biometricLabelKey()).toBe(labelKey);
    });

    it("keeps the default biometric label on a device that is not a desktop", () => {
      platformUtilsService.getDevice.mockReturnValue(DeviceType.ChromeExtension);

      expect(searchSetup()["unlockWithBiometrics"].labelKey).toBeUndefined();
    });
  });
});
