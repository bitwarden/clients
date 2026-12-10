import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { PolicyId, UserId } from "@bitwarden/common/types/guid";

import { DesktopAutofillService } from "../../../../autofill/services/desktop-autofill.service";
import { DesktopBiometricsService } from "../../../../key-management/biometrics/desktop.biometrics.service";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";

import { SettingsSearchStateService } from "./settings-search-state.service";
import { SettingsSearchEntryId } from "./settings-search.registry";

const makePolicy = (enabled: boolean) =>
  new Policy({
    id: "policy-id" as PolicyId,
    organizationId: "org-id",
    type: PolicyType.RemoveUnlockWithPin,
    data: null,
    enabled,
    revisionDate: new Date().toISOString(),
  });

describe("SettingsSearchStateService", () => {
  const userId = "user-id" as UserId;
  const accountService = mockAccountServiceWith(userId);
  const biometricsService = mock<DesktopBiometricsService>();
  const configService = mock<ConfigService>();
  const desktopAutofillService = mock<DesktopAutofillService>();
  const desktopSettingsService = mock<DesktopSettingsService>();
  const logService = mock<LogService>();
  const pinService = mock<PinServiceAbstraction>();
  const platformUtilsService = mock<PlatformUtilsService>();
  const policyService = mock<PolicyService>();
  const userVerificationService = mock<UserVerificationService>();
  const vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();

  let sshAgentEnabled$: BehaviorSubject<boolean>;
  let originalIpc: unknown;

  beforeEach(() => {
    jest.clearAllMocks();
    originalIpc = (global as any).ipc;
    (global as any).ipc = { platform: { isDev: false, isWindowsStore: false } };

    sshAgentEnabled$ = new BehaviorSubject(false);
    desktopSettingsService.sshAgentEnabled$ = sshAgentEnabled$;
    platformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);
    policyService.policiesByType$.mockReturnValue(of([]));
    configService.getFeatureFlag$.mockReturnValue(of(false));
    biometricsService.canEnableBiometricUnlock.mockResolvedValue(false);
    pinService.isPinSet.mockResolvedValue(false);
    vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(false);
    userVerificationService.hasMasterPassword.mockResolvedValue(true);
    desktopAutofillService.getPasskeyProviderState.mockResolvedValue({
      registered: false,
      enabled: false,
    });

    TestBed.configureTestingModule({
      providers: [
        SettingsSearchStateService,
        { provide: AccountService, useValue: accountService },
        { provide: DesktopBiometricsService, useValue: biometricsService },
        { provide: ConfigService, useValue: configService },
        { provide: DesktopAutofillService, useValue: desktopAutofillService },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: LogService, useValue: logService },
        { provide: PinServiceAbstraction, useValue: pinService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: PolicyService, useValue: policyService },
        { provide: UserVerificationService, useValue: userVerificationService },
        { provide: VaultTimeoutSettingsService, useValue: vaultTimeoutSettingsService },
      ],
    });
  });

  afterEach(() => {
    (global as any).ipc = originalIpc;
  });

  const create = () => TestBed.inject(SettingsSearchStateService);
  const visible = (service: SettingsSearchStateService, id: SettingsSearchEntryId) =>
    service.isVisible()(id);
  const entry = (service: SettingsSearchStateService, id: SettingsSearchEntryId) =>
    service.entries().find((e) => e.id === id)!;

  it("re-evaluates row visibility when a stored setting changes", () => {
    const service = create();
    expect(visible(service, "sshAgentPromptBehavior")).toBe(false);

    sshAgentEnabled$.next(true);

    expect(visible(service, "sshAgentPromptBehavior")).toBe(true);
  });

  it("labels the restart entry like its row, which depends on the PIN policy", () => {
    const policies$ = new BehaviorSubject<Policy[]>([]);
    policyService.policiesByType$.mockReturnValue(policies$);
    const service = create();
    expect(entry(service, "requireMasterPasswordOnAppRestart").labelKey).toBe(
      "requireMasterPasswordOrPinOnAppRestart",
    );

    policies$.next([makePolicy(true)]);

    expect(entry(service, "requireMasterPasswordOnAppRestart").labelKey).toBe(
      "requireMasterPasswordOnAppRestart",
    );
  });

  it.each([
    [DeviceType.MacOsDesktop, "unlockWithTouchId", "runInBackgroundDescMacVfo1"],
    [DeviceType.WindowsDesktop, "unlockWithWindowsHello", "runInBackgroundDescVfo1"],
    [DeviceType.LinuxDesktop, "unlockWithPolkit", "runInBackgroundDescVfo1"],
  ])("uses the platform's copy on %s", (device, biometricLabel, runInBackgroundDesc) => {
    platformUtilsService.getDevice.mockReturnValue(device);
    const service = create();

    expect(entry(service, "unlockWithBiometrics").labelKey).toBe(biometricLabel);
    expect(entry(service, "runInBackground").descriptionKey).toBe(runInBackgroundDesc);
  });

  it("hides PIN unlock when the policy removes it and no PIN is set", async () => {
    policyService.policiesByType$.mockReturnValue(of([makePolicy(true)]));
    const service = create();
    await service.refresh();
    expect(visible(service, "unlockWithPin")).toBe(false);

    pinService.isPinSet.mockResolvedValue(true);
    await service.refresh();

    expect(visible(service, "unlockWithPin")).toBe(true);
  });

  it("shows biometric settings only once refresh finds biometrics are supported", async () => {
    vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
    const service = create();
    expect(visible(service, "unlockWithBiometrics")).toBe(false);

    biometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
    await service.refresh();

    expect(visible(service, "unlockWithBiometrics")).toBe(true);
    expect(visible(service, "autoPromptBiometrics")).toBe(true);
    expect(visible(service, "requireMasterPasswordOnAppRestart")).toBe(false);
  });

  it("shows require master password on restart on Windows with biometric unlock on", async () => {
    platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);
    biometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
    vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
    const service = create();
    await service.refresh();

    expect(visible(service, "requireMasterPasswordOnAppRestart")).toBe(true);
    expect(visible(service, "autoPromptBiometrics")).toBe(false);
  });

  it("shows the passkey provider only when the app is registered", async () => {
    const service = create();
    await service.refresh();
    expect(visible(service, "passkeyProvider")).toBe(false);

    desktopAutofillService.getPasskeyProviderState.mockResolvedValue({
      registered: true,
      enabled: false,
    });
    await service.refresh();

    expect(visible(service, "passkeyProvider")).toBe(true);
  });

  it("keeps the last known state when a refresh fails", async () => {
    pinService.isPinSet.mockResolvedValue(true);
    policyService.policiesByType$.mockReturnValue(of([makePolicy(true)]));
    const service = create();
    await service.refresh();

    pinService.isPinSet.mockRejectedValue(new Error("unavailable"));
    await service.refresh();

    expect(visible(service, "unlockWithPin")).toBe(true);
    expect(logService.error).toHaveBeenCalled();
  });

  it.each([
    [DeviceType.WindowsDesktop, true],
    [DeviceType.MacOsDesktop, false],
  ])("shows autotype GA when its flag is on, on %s: %s", (device, expected) => {
    platformUtilsService.getDevice.mockReturnValue(device);
    configService.getFeatureFlag$.mockImplementation((flag) =>
      of(flag === FeatureFlag.WindowsDesktopAutotypeGA),
    );
    const service = create();

    expect(visible(service, "autotypeGa")).toBe(expected);
    expect(visible(service, "autotype")).toBe(false);
  });

  it.each([
    [DeviceType.MacOsDesktop, { duckDuckGoBrowserIntegration: true, allowScreenshots: true }],
    [DeviceType.WindowsDesktop, { duckDuckGoBrowserIntegration: false, allowScreenshots: true }],
    [DeviceType.LinuxDesktop, { duckDuckGoBrowserIntegration: false, allowScreenshots: false }],
  ])("shows the platform-specific settings on %s", (device, expected) => {
    platformUtilsService.getDevice.mockReturnValue(device);
    const service = create();

    expect(visible(service, "duckDuckGoBrowserIntegration")).toBe(
      expected.duckDuckGoBrowserIntegration,
    );
    expect(visible(service, "allowScreenshots")).toBe(expected.allowScreenshots);
  });
});
