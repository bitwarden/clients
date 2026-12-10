import { Injectable, computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { DeviceType } from "@bitwarden/common/enums";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopAutofillService } from "../../../../autofill/services/desktop-autofill.service";
import { DesktopBiometricsService } from "../../../../key-management/biometrics/desktop.biometrics.service";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { showAllowScreenshots } from "../advanced/advanced-settings";
import { runInBackgroundDescriptionKey, showOpenAtLogin } from "../general/startup-settings";
import {
  autotypeVisibility$,
  showDuckDuckGoIntegration,
} from "../integrations/integration-settings";
import {
  UnlockSettingsState,
  biometricUnlockLabelKey,
  pinAllowedByPolicy$,
  requireMasterPasswordOnAppRestartLabelKey,
  showAutoPromptBiometrics,
  showRequireMasterPasswordOnAppRestart,
  showUnlockWithBiometrics,
  showUnlockWithPin,
} from "../security/unlock-settings";

import {
  SETTINGS_SEARCH_ENTRIES,
  SettingsSearchEntry,
  SettingsSearchVisibility,
  withSettingsSearchOverrides,
} from "./settings-search.registry";

/** Stored state that has no observable, so it is read again by `refresh`. */
interface PolledState {
  readonly supportsBiometric: boolean;
  readonly pin: boolean;
  readonly biometric: boolean;
  readonly userHasMasterPassword: boolean;
  readonly passkeyProviderRegistered: boolean;
}

/**
 * Supplies settings search with its entries and with which setting rows are shown. Works from the
 * stored settings rather than the pages' forms, so settings on pages that are not open are found.
 */
@Injectable()
export class SettingsSearchStateService {
  private readonly accountService = inject(AccountService);
  private readonly biometricsService = inject(DesktopBiometricsService);
  private readonly configService = inject(ConfigService);
  private readonly desktopAutofillService = inject(DesktopAutofillService);
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly logService = inject(LogService);
  private readonly pinService = inject(PinServiceAbstraction);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly policyService = inject(PolicyService);
  private readonly userVerificationService = inject(UserVerificationService);
  private readonly vaultTimeoutSettingsService = inject(VaultTimeoutSettingsService);

  private readonly device = this.platformUtilsService.getDevice();
  private readonly isDesktop =
    this.device === DeviceType.MacOsDesktop ||
    this.device === DeviceType.WindowsDesktop ||
    this.device === DeviceType.LinuxDesktop;

  private readonly pinAllowedByPolicy = toSignal(
    pinAllowedByPolicy$(this.accountService, this.policyService),
    { initialValue: true },
  );
  private readonly sshAgentEnabled = toSignal(this.desktopSettingsService.sshAgentEnabled$, {
    initialValue: false,
  });
  private readonly autotype = toSignal(autotypeVisibility$(this.configService, this.device), {
    initialValue: { mvp: false, ga: false },
  });
  private readonly polled = signal<PolledState>({
    supportsBiometric: false,
    pin: false,
    biometric: false,
    userHasMasterPassword: false,
    passkeyProviderRegistered: false,
  });

  readonly entries = computed((): SettingsSearchEntry[] =>
    withSettingsSearchOverrides(SETTINGS_SEARCH_ENTRIES, {
      unlockWithBiometrics: this.isDesktop
        ? { labelKey: biometricUnlockLabelKey(this.device) }
        : {},
      requireMasterPasswordOnAppRestart: {
        labelKey: requireMasterPasswordOnAppRestartLabelKey(this.pinAllowedByPolicy()),
      },
      runInBackground: { descriptionKey: runInBackgroundDescriptionKey(this.device) },
    }),
  );

  readonly isVisible = computed((): SettingsSearchVisibility => {
    const polled = this.polled();
    const unlock: UnlockSettingsState = {
      device: this.device,
      pinAllowedByPolicy: this.pinAllowedByPolicy(),
      supportsBiometric: polled.supportsBiometric,
      pin: polled.pin,
      biometric: polled.biometric,
      userHasMasterPassword: polled.userHasMasterPassword,
      userHasPinSet: polled.pin,
    };
    const sshAgentEnabled = this.sshAgentEnabled();
    const autotype = this.autotype();

    return (id) => {
      switch (id) {
        case "unlockWithPin":
          return showUnlockWithPin(unlock);
        case "unlockWithBiometrics":
          return showUnlockWithBiometrics(unlock);
        case "requireMasterPasswordOnAppRestart":
          return showRequireMasterPasswordOnAppRestart(unlock);
        case "autoPromptBiometrics":
          return showAutoPromptBiometrics(unlock);
        case "openAtLogin":
          return showOpenAtLogin();
        case "sshAgentPromptBehavior":
          return sshAgentEnabled;
        case "duckDuckGoBrowserIntegration":
          return showDuckDuckGoIntegration(this.device);
        case "passkeyProvider":
          return polled.passkeyProviderRegistered;
        case "autotype":
          return autotype.mvp;
        case "autotypeGa":
          return autotype.ga;
        case "allowScreenshots":
          return showAllowScreenshots(this.device);
        default:
          return true;
      }
    };
  });

  /** Reads the state that has no observable again, e.g. when the user starts a search. */
  async refresh(): Promise<void> {
    try {
      const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
      const [supportsBiometric, pin, biometric, userHasMasterPassword, passkeyProviderRegistered] =
        await Promise.all([
          this.biometricsService.canEnableBiometricUnlock(),
          this.pinService.isPinSet(userId),
          this.vaultTimeoutSettingsService.isBiometricLockSet(userId),
          this.userVerificationService.hasMasterPassword(),
          this.desktopAutofillService
            .getPasskeyProviderState()
            .then((state) => state.registered)
            .catch(() => false),
        ]);
      this.polled.set({
        supportsBiometric,
        pin,
        biometric,
        userHasMasterPassword,
        passkeyProviderRegistered,
      });
    } catch (e) {
      this.logService.error("Failed to read settings search state", e);
    }
  }
}
