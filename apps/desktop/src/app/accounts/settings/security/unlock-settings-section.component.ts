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
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { CalloutModule, DialogService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SetPinComponent } from "../../../../auth/components/set-pin.component";
import { BiometricUnlockSettingsService } from "../../../../key-management/biometrics/biometric-unlock-settings.service";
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
 * The Unlock methods section: unlock with PIN or biometrics, and their restart options. Each
 * change is saved through the PIN and biometric services, then the switches are read again from
 * storage, so they always show what is stored. The section's setup decides which settings are
 * shown, so the component also refreshes that state.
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
  private readonly biometricUnlockSettings = inject(BiometricUnlockSettingsService);
  private readonly biometricsService = inject(DesktopBiometricsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogService = inject(DialogService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly logService = inject(LogService);
  private readonly messagingService = inject(MessagingService);
  private readonly pinService = inject(PinServiceAbstraction);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly stateRefresh = inject(SettingsSearchRefresh);
  private readonly validationService = inject(ValidationService);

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

  protected readonly form = this.formBuilder.nonNullable.group({
    pin: false,
    pinLockWithMasterPassword: false,
    biometric: false,
    requireMasterPasswordOnAppRestart: true,
    autoPromptBiometrics: false,
  });
  /** Whether to warn that biometrics can unlock after a restart. Follows the switch. */
  protected readonly showRestartWarning = signal(false);

  constructor() {
    this.form.controls.requireMasterPasswordOnAppRestart.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((required) => this.showRestartWarning.set(!required));
  }

  async ngOnInit() {
    await this.loadForm();

    const controls = this.form.controls;
    this.saveOnChange(controls.pin, (value) => this.savePin(value));
    this.saveOnChange(controls.pinLockWithMasterPassword, (value) =>
      this.pinService.setPinLockType(
        value ? "AfterFirstUnlock" : "BeforeFirstUnlock",
        this.currentUserId(),
      ),
    );
    this.saveOnChange(controls.biometric, (value) => this.saveBiometric(value));
    this.saveOnChange(controls.requireMasterPasswordOnAppRestart, (value) =>
      this.biometricUnlockSettings.setRequireMasterPasswordOnAppRestart(
        this.currentUserId(),
        value,
      ),
    );
    this.saveOnChange(controls.autoPromptBiometrics, (value) =>
      this.biometricUnlockSettings.setAutoPrompt(this.currentUserId(), value),
    );

    let supportsBiometric = await this.biometricsService.canEnableBiometricUnlock();
    const timerId = setInterval(async () => {
      const supported = await this.biometricsService.canEnableBiometricUnlock();
      if (supported !== supportsBiometric) {
        supportsBiometric = supported;
        this.stateRefresh.refresh();
      }
    }, 1000);
    this.destroyRef.onDestroy(() => clearInterval(timerId));
  }

  /** Sets the switches to the stored settings without saving them. */
  private async loadForm() {
    const userId = this.currentUserId();
    const [pin, pinLockType, biometricSettings] = await Promise.all([
      this.pinService.isPinSet(userId),
      this.pinService.getPinLockType(userId),
      this.biometricUnlockSettings.getSettings(userId),
    ]);
    this.form.setValue(
      {
        pin,
        pinLockWithMasterPassword: pinLockType === "AfterFirstUnlock",
        ...biometricSettings,
      },
      { emitEvent: false },
    );
    this.showRestartWarning.set(!biometricSettings.requireMasterPasswordOnAppRestart);
  }

  /**
   * Runs `save` for each change of `control`, one change at a time, shows any error, then reads
   * the switches back from storage.
   */
  private saveOnChange(control: FormControl<boolean>, save: (value: boolean) => Promise<void>) {
    control.valueChanges
      .pipe(
        concatMap(async (value) => {
          try {
            await save(value);
          } catch (error) {
            this.logService.error("Error saving an unlock setting: ", error);
            this.validationService.showError(error);
          }
          await this.reload();
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private async reload() {
    try {
      await this.loadForm();
    } catch (error) {
      this.logService.error("Error reading the unlock settings: ", error);
    }
    this.messagingService.send("redrawMenu");
    this.stateRefresh.refresh();
  }

  private async savePin(enabled: boolean) {
    const userId = this.currentUserId();
    if (enabled) {
      const dialogRef = SetPinComponent.open(this.dialogService);
      if (dialogRef != null) {
        await firstValueFrom(dialogRef.closed);
      }
      return;
    }
    await this.biometricUnlockSettings.allowUnlockAfterRestartWithoutPin(userId);
    await this.pinService.unsetPin(userId);
  }

  private async saveBiometric(enabled: boolean) {
    const userId = this.currentUserId();
    if (!enabled) {
      await this.biometricUnlockSettings.disable(userId);
    } else if ((await this.biometricUnlockSettings.setUpIfNeeded()) === "manualSetupNeeded") {
      await this.offerManualBiometricsSetup();
    } else {
      await this.biometricUnlockSettings.enable(userId);
    }
  }

  private async offerManualBiometricsSetup() {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "biometricsManualSetupTitle" },
      content: { key: "biometricsManualSetupDesc" },
      type: "warning",
    });
    if (confirmed) {
      this.platformUtilsService.launchUri("https://bitwarden.com/help/biometrics/");
    }
  }
}
