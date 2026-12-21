import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormBuilder, FormControl } from "@angular/forms";
import { firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { DeviceType } from "@bitwarden/common/enums";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { CalloutModule, DialogService } from "@bitwarden/components";
import { BiometricStateService, BiometricsStatus, KeyService } from "@bitwarden/key-management";
import { I18nPipe } from "@bitwarden/ui-common";
import { AutoUnlockService } from "@bitwarden/unlock";

import { SetPinComponent } from "../../../../auth/components/set-pin.component";
import { DesktopBiometricsService } from "../../../../key-management/biometrics/desktop.biometrics.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";
import { SettingsSwitchComponent } from "../shared/settings-switch.component";

/** Biometric and restart labels depend on the device and PIN policy; the section's setup supplies them. */
export const UNLOCK_SETTINGS = {
  unlockWithPin: { id: "unlockWithPin", labelKey: "unlockWithPin" },
  pinLockWithMasterPassword: {
    id: "pinLockWithMasterPassword",
    labelKey: "lockWithMasterPassOnRestart1",
  },
  unlockWithBiometrics: {
    id: "unlockWithBiometrics",
    labelKey: "unlockWithBiometrics",
    keywords: [
      "unlockWithTouchId",
      "unlockWithWindowsHello",
      "unlockWithPolkit",
      "settingsSearchKeywordsBiometrics",
    ],
  },
  requireMasterPasswordOnAppRestart: {
    id: "requireMasterPasswordOnAppRestart",
    labelKey: "requireMasterPasswordOnAppRestart",
    descriptionKey: "requireMasterPasswordOnAppRestartDescVfo1",
    keywords: ["requireMasterPasswordOrPinOnAppRestart"],
  },
  autoPromptBiometrics: {
    id: "autoPromptBiometrics",
    labelKey: "autoPromptTouchId",
    keywords: ["settingsSearchKeywordsBiometrics"],
  },
} satisfies Record<string, SettingDeclaration>;

/**
 * The Unlock methods section: unlock with PIN or biometrics, and their restart options. The
 * section's setup decides which settings are shown from the stored state, so the component
 * refreshes that state after each change.
 */
@Component({
  selector: "app-unlock-settings-section",
  templateUrl: "unlock-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CalloutModule, I18nPipe, SettingsSwitchComponent],
})
export class UnlockSettingsSectionComponent implements OnInit {
  protected readonly settings = UNLOCK_SETTINGS;

  private readonly accountService = inject(AccountService);
  private readonly autoUnlockService = inject(AutoUnlockService);
  private readonly biometricStateService = inject(BiometricStateService);
  private readonly biometricsService = inject(DesktopBiometricsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogService = inject(DialogService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly keyService = inject(KeyService);
  private readonly logService = inject(LogService);
  private readonly messagingService = inject(MessagingService);
  private readonly pinService = inject(PinServiceAbstraction);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly stateRefresh = inject(SettingsSearchRefresh);
  private readonly userVerificationService = inject(UserVerificationService);
  private readonly validationService = inject(ValidationService);
  private readonly vaultTimeoutSettingsService = inject(VaultTimeoutSettingsService);

  private readonly device = this.platformUtilsService.getDevice();
  private readonly isMac = this.device === DeviceType.MacOsDesktop;
  private readonly isWindowsOrLinux =
    this.device === DeviceType.WindowsDesktop || this.device === DeviceType.LinuxDesktop;

  private readonly activeAccount = toSignal(this.accountService.activeAccount$, {
    requireSync: true,
  });
  private readonly currentUserId = computed(() => {
    const account = this.activeAccount();
    if (account == null) {
      throw new Error("No active account");
    }
    return account.id;
  });

  private readonly supportsBiometric = signal(false);
  private readonly userHasMasterPassword = signal(false);
  private readonly userHasPinSet = signal(false);

  protected readonly form = this.formBuilder.nonNullable.group({
    pin: false,
    pinLockWithMasterPassword: false,
    biometric: false,
    requireMasterPasswordOnAppRestart: true,
    autoPromptBiometrics: false,
  });
  /**
   * Whether to warn that biometrics can unlock after a restart. Follows the switch; `emitEvent:
   * false` writes skip it, so use `setWithoutSaving`.
   */
  protected readonly showRestartWarning = signal(false);

  constructor() {
    this.form.controls.requireMasterPasswordOnAppRestart.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((required) => this.showRestartWarning.set(!required));
  }

  async ngOnInit() {
    const userId = this.currentUserId();
    const [
      hasMasterPassword,
      pinSet,
      pinLockType,
      biometric,
      hasPersistentKey,
      autoPromptBiometrics,
    ] = await Promise.all([
      this.userVerificationService.hasMasterPassword(),
      this.pinService.isPinSet(userId),
      this.pinService.getPinLockType(userId),
      this.vaultTimeoutSettingsService.isBiometricLockSet(userId),
      this.biometricsService.hasPersistentKey(userId),
      firstValueFrom(this.biometricStateService.promptAutomatically$(userId)),
    ]);
    this.userHasMasterPassword.set(hasMasterPassword);
    this.userHasPinSet.set(pinSet);

    this.form.setValue(
      {
        pin: pinSet,
        pinLockWithMasterPassword: pinLockType === "AfterFirstUnlock",
        biometric,
        requireMasterPasswordOnAppRestart: !hasPersistentKey,
        autoPromptBiometrics,
      },
      { emitEvent: false },
    );
    this.showRestartWarning.set(!this.form.controls.requireMasterPasswordOnAppRestart.value);

    const controls = this.form.controls;
    this.saveOnChange(controls.pin, (value) => this.updatePinHandler(value));
    this.saveOnChange(controls.pinLockWithMasterPassword, (value) =>
      this.updatePinLockWithMasterPasswordHandler(value),
    );
    this.saveOnChange(controls.biometric, (value) => this.updateBiometricHandler(value));
    this.saveOnChange(controls.requireMasterPasswordOnAppRestart, (value) =>
      this.updateRequireMasterPasswordOnAppRestartHandler(value),
    );
    this.saveOnChange(controls.autoPromptBiometrics, (value) =>
      this.updateAutoPromptBiometricsHandler(value),
    );

    this.supportsBiometric.set(await this.biometricsService.canEnableBiometricUnlock());
    const timerId = setInterval(async () => {
      const supportsBiometric = await this.biometricsService.canEnableBiometricUnlock();
      if (supportsBiometric !== this.supportsBiometric()) {
        this.supportsBiometric.set(supportsBiometric);
        this.stateRefresh.refresh();
      }
    }, 1000);
    this.destroyRef.onDestroy(() => clearInterval(timerId));
  }

  /** Runs `save` for each change of `control`, one change at a time. */
  private saveOnChange(control: FormControl<boolean>, save: (value: boolean) => Promise<void>) {
    control.valueChanges.pipe(concatMap(save), takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  private setWithoutSaving(control: FormControl<boolean>, value: boolean) {
    control.setValue(value, { emitEvent: false });
    this.showRestartWarning.set(!this.form.controls.requireMasterPasswordOnAppRestart.value);
  }

  private async updatePinHandler(value: boolean) {
    try {
      await this.updatePin(value);
    } catch (error) {
      this.logService.error("Error updating unlock with PIN: ", error);
      this.setWithoutSaving(this.form.controls.pin, !value);
      this.validationService.showError(error);
    } finally {
      this.messagingService.send("redrawMenu");
      this.stateRefresh.refresh();
    }
  }

  private async updatePin(value: boolean) {
    if (value) {
      const dialogRef = SetPinComponent.open(this.dialogService);

      if (dialogRef == null) {
        this.setWithoutSaving(this.form.controls.pin, false);
        return;
      }

      const pinSet = await firstValueFrom(dialogRef.closed);
      this.userHasPinSet.set(pinSet ?? false);
      this.setWithoutSaving(this.form.controls.pin, this.userHasPinSet());
      if (pinSet) {
        const pinLockType = await this.pinService.getPinLockType(this.currentUserId());
        this.setWithoutSaving(
          this.form.controls.pinLockWithMasterPassword,
          pinLockType === "AfterFirstUnlock",
        );
      }
    } else {
      const userId = this.currentUserId();

      // On Windows and Linux if a user turned off PIN without having a MP and has biometrics + require MP/PIN on restart enabled.
      if (
        this.isWindowsOrLinux &&
        this.supportsBiometric() &&
        this.form.controls.requireMasterPasswordOnAppRestart.value &&
        this.form.controls.biometric.value &&
        !this.userHasMasterPassword()
      ) {
        // Allow biometric unlock on app restart so the user doesn't get into a bad state.
        await this.enrollPersistentBiometricIfNeeded(userId);
      }
      await this.pinService.unsetPin(userId);
    }
  }

  private async updatePinLockWithMasterPasswordHandler(value: boolean) {
    try {
      await this.pinService.setPinLockType(
        value ? "AfterFirstUnlock" : "BeforeFirstUnlock",
        this.currentUserId(),
      );
    } catch (error) {
      this.logService.error("Error updating the PIN lock type: ", error);
      this.setWithoutSaving(this.form.controls.pinLockWithMasterPassword, !value);
      this.validationService.showError(error);
    }
  }

  private async updateBiometricHandler(value: boolean) {
    try {
      await this.updateBiometric(value);
    } catch (error) {
      this.logService.error("Error updating unlock with biometrics: ", error);
      this.setWithoutSaving(this.form.controls.biometric, false);
      // Keep the stored state in line with the form, e.g. when storing the key failed.
      const userId = this.currentUserId();
      await this.biometricStateService.setBiometricUnlockEnabled(false, userId);
      this.validationService.showError(error);
    } finally {
      this.messagingService.send("redrawMenu");
      this.stateRefresh.refresh();
    }
  }

  private async updateBiometric(enabled: boolean) {
    const activeUserId = this.currentUserId();
    if (!enabled || !this.supportsBiometric()) {
      this.setWithoutSaving(this.form.controls.biometric, false);
      await this.biometricStateService.setBiometricUnlockEnabled(false, activeUserId);
      await this.biometricsService.deleteBiometricUnlockKeyForUser(activeUserId);
      await this.autoUnlockService.refreshAutoUnlockKey(activeUserId);
      return;
    }

    const status = await this.biometricsService.getBiometricsStatus();

    if (status === BiometricsStatus.AutoSetupNeeded) {
      await this.biometricsService.setupBiometrics();
    } else if (status === BiometricsStatus.ManualSetupNeeded) {
      const confirmed = await this.dialogService.openSimpleDialog({
        title: { key: "biometricsManualSetupTitle" },
        content: { key: "biometricsManualSetupDesc" },
        type: "warning",
      });
      if (confirmed) {
        this.platformUtilsService.launchUri("https://bitwarden.com/help/biometrics/");
      }
      return;
    }

    await this.biometricStateService.setBiometricUnlockEnabled(true, activeUserId);
    // Stored first, so biometric unlock works even if the persistent enrollment below fails.
    const userKey = await this.getUserKey(activeUserId);
    await this.biometricsService.setBiometricProtectedUnlockKeyForUser(activeUserId, userKey);

    if (this.isWindowsOrLinux) {
      // Recommended settings for Windows Hello and Linux system authentication
      this.setWithoutSaving(this.form.controls.autoPromptBiometrics, false);
      await this.biometricStateService.setPromptAutomatically(false, activeUserId);

      // If the user doesn't have a MP or PIN then they have to use biometrics on app restart.
      if (!this.userHasMasterPassword() && !this.userHasPinSet()) {
        // Allow biometric unlock on app restart so the user doesn't get into a bad state.
        // A failed enrollment (e.g. cancelled Windows Hello prompt) is not fatal: the key stored
        // above still allows biometric unlock.
        await this.enrollPersistentBiometricIfNeeded(activeUserId);
      } else {
        // Awaited instead of emitted: the change handler deletes the biometric key before storing
        // it again, and running it in parallel races the validation below.
        this.setWithoutSaving(this.form.controls.requireMasterPasswordOnAppRestart, true);
        await this.updateRequireMasterPasswordOnAppRestart(true, activeUserId);
      }
    } else if (this.isMac) {
      // Touch ID always persists the key. Enrolling records the enrolled key id, so the
      // re-enrollment migration detects a key rotation. A failure is not fatal: the key stored
      // above still allows biometric unlock.
      try {
        await this.biometricsService.enrollPersistent(activeUserId, userKey);
      } catch (error) {
        this.logService.error("Error enrolling persistent biometric unlock: ", error);
        this.validationService.showError(error);
      }
    }

    await this.autoUnlockService.refreshAutoUnlockKey(activeUserId);

    // Validate the key is stored in case biometrics fail.
    const biometricSet =
      (await this.biometricsService.getBiometricsStatusForUser(activeUserId)) ===
      BiometricsStatus.Available;
    this.setWithoutSaving(this.form.controls.biometric, biometricSet);
    if (!biometricSet) {
      await this.biometricStateService.setBiometricUnlockEnabled(false, activeUserId);
    }
  }

  private async updateRequireMasterPasswordOnAppRestartHandler(enabled: boolean) {
    const userId = this.currentUserId();
    try {
      await this.updateRequireMasterPasswordOnAppRestart(enabled, userId);
    } catch (error) {
      this.logService.error("Error updating require master password on app restart: ", error);
      this.validationService.showError(error);
    }
  }

  private async updateAutoPromptBiometricsHandler(enabled: boolean) {
    try {
      await this.biometricStateService.setPromptAutomatically(enabled, this.currentUserId());
    } catch (error) {
      this.logService.error("Error updating the automatic biometric prompt: ", error);
      this.setWithoutSaving(this.form.controls.autoPromptBiometrics, !enabled);
      this.validationService.showError(error);
    }
  }

  private async updateRequireMasterPasswordOnAppRestart(enabled: boolean, userId: UserId) {
    if (enabled) {
      const userKey = await this.getUserKey(userId);
      await this.biometricsService.deleteBiometricUnlockKeyForUser(userId);
      await this.biometricsService.setBiometricProtectedUnlockKeyForUser(userId, userKey);
    } else {
      await this.enrollPersistentBiometricIfNeeded(userId);
    }
  }

  private async getUserKey(userId: UserId): Promise<UserKey> {
    const userKey = await firstValueFrom(this.keyService.userKey$(userId));
    if (userKey == null) {
      throw new Error("User key is not available");
    }
    return userKey;
  }

  private async enrollPersistentBiometricIfNeeded(userId: UserId): Promise<void> {
    try {
      if (!(await this.biometricsService.hasPersistentKey(userId))) {
        const userKey = await this.getUserKey(userId);
        await this.biometricsService.enrollPersistent(userId, userKey);
        this.setWithoutSaving(this.form.controls.requireMasterPasswordOnAppRestart, false);
      }
    } catch (error) {
      this.logService.error("Error enrolling persistent biometric unlock: ", error);
      this.validationService.showError(error);
    }
  }
}
