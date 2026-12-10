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
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { EMPTY, combineLatest, firstValueFrom, from, fromEvent } from "rxjs";
import { catchError, concatMap, switchMap } from "rxjs/operators";

import { PremiumBadgeComponent } from "@bitwarden/angular/billing/components/premium-badge";
import {
  AutotypeShortcutComponent,
  formatAutotypeShortcut,
} from "@bitwarden/angular/desktop-native/components/autotype-shortcut.component";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { DeviceType } from "@bitwarden/common/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import {
  BadgeComponent,
  ButtonModule,
  DialogService,
  FormFieldModule,
  LinkModule,
  Option,
  SelectModule,
  SwitchComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SshAgentPromptType } from "../../../../autofill/models/ssh-agent-setting";
import { DesktopAutofillSettingsService } from "../../../../autofill/services/desktop-autofill-settings.service";
import {
  DesktopAutofillService,
  PasskeyProviderState,
} from "../../../../autofill/services/desktop-autofill.service";
import { DesktopAutotypeMvpService } from "../../../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../../../autofill/services/desktop-autotype.service";
import { DesktopPremiumUpgradePromptService } from "../../../../billing/services/desktop-premium-upgrade-prompt.service";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { NativeMessagingManifestService } from "../../../services/native-messaging-manifest.service";
import { SettingsGroupComponent } from "../shared/settings-group.component";
import { SettingsSelectRowComponent } from "../shared/settings-select-row.component";
import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

import { autotypeVisibility$, showDuckDuckGoIntegration } from "./integration-settings";

@Component({
  templateUrl: "integrations-settings.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: PremiumUpgradePromptService, useClass: DesktopPremiumUpgradePromptService },
  ],
  imports: [
    BadgeComponent,
    ButtonModule,
    FormFieldModule,
    I18nPipe,
    LinkModule,
    PremiumBadgeComponent,
    ReactiveFormsModule,
    SelectModule,
    SettingsGroupComponent,
    SettingsSelectRowComponent,
    SettingsSwitchStateComponent,
    SwitchComponent,
    TypographyModule,
  ],
})
export class IntegrationsSettingsComponent implements OnInit {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly configService = inject(ConfigService);
  private readonly desktopAutofillService = inject(DesktopAutofillService);
  private readonly desktopAutofillSettingsService = inject(DesktopAutofillSettingsService);
  private readonly desktopAutotypeMvpService = inject(DesktopAutotypeMvpService);
  private readonly desktopAutotypeService = inject(DesktopAutotypeService);
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogService = inject(DialogService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly nativeMessagingManifestService = inject(NativeMessagingManifestService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly stateService = inject(StateService);

  private readonly device = this.platformUtilsService.getDevice();

  protected readonly showDuckDuckGoIntegrationOption = showDuckDuckGoIntegration(this.device);
  private readonly autotypeVisibility = toSignal(
    autotypeVisibility$(this.configService, this.device),
    { initialValue: { mvp: false, ga: false } },
  );
  protected readonly showEnableAutotype = computed(() => this.autotypeVisibility().mvp);
  protected readonly showEnableAutotypeGa = computed(() => this.autotypeVisibility().ga);

  protected readonly passkeyProviderState = signal<PasskeyProviderState | undefined>(undefined);
  protected readonly showPasskeyProviderSetting = computed(
    () => this.passkeyProviderState()?.registered === true,
  );

  protected readonly sshAgentPromptBehaviorOptions: Option<SshAgentPromptType>[] = [
    {
      label: this.i18nService.t("sshAgentPromptBehaviorAlwaysVfo1"),
      value: SshAgentPromptType.Always,
    },
    { label: this.i18nService.t("sshAgentPromptBehaviorNever"), value: SshAgentPromptType.Never },
    {
      label: this.i18nService.t("sshAgentPromptBehaviorRememberUntilLockVfo1"),
      value: SshAgentPromptType.RememberUntilLock,
    },
  ];

  protected readonly form = this.formBuilder.nonNullable.group({
    enableSshAgent: false,
    sshAgentPromptBehavior: SshAgentPromptType.Always,
    enableDuckDuckGoBrowserIntegration: false,
    enableAutotype: this.formBuilder.nonNullable.control<boolean>({
      value: false,
      disabled: true,
    }),
    autotypeShortcut: [null as string | null],
    enableAutotypeGa: this.formBuilder.nonNullable.control<boolean>({
      value: false,
      disabled: true,
    }),
    autotypeGaShortcut: [null as string | null],
  });
  protected readonly formValue = signal(this.form.value);

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    void this.loadPasskeyProviderSetting();

    const { autotypeShortcut, autotypeGaShortcut, ...values } = await firstValueFrom(
      combineLatest({
        enableSshAgent: this.desktopSettingsService.sshAgentEnabled$,
        sshAgentPromptBehavior: this.desktopSettingsService.sshAgentPromptBehavior$,
        enableDuckDuckGoBrowserIntegration:
          this.desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$,
        enableAutotype: this.desktopAutotypeMvpService.autotypeEnabledUserSetting$,
        autotypeShortcut: this.desktopAutotypeMvpService.autotypeKeyboardShortcut$,
        enableAutotypeGa: this.desktopAutotypeService.autotypeEnabledUserSetting$,
        autotypeGaShortcut: this.desktopAutotypeService.autotypeKeyboardShortcut$,
      }),
    );
    this.form.setValue(
      {
        ...values,
        autotypeShortcut: this.formatShortcut(autotypeShortcut),
        autotypeGaShortcut: this.formatShortcut(autotypeGaShortcut),
      },
      { emitEvent: false },
    );
    this.formValue.set(this.form.value);

    // Autotype is only available on Windows
    if (this.device === DeviceType.WindowsDesktop) {
      this.accountService.activeAccount$
        .pipe(
          getUserId,
          switchMap((userId) =>
            this.billingAccountProfileStateService.hasPremiumFromAnySource$(userId),
          ),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((hasPremium) => {
          if (hasPremium) {
            this.form.controls.enableAutotype.enable(); // MVP, delete with PM-41067
            this.form.controls.enableAutotypeGa.enable();
          }
        });
    }

    this.form.controls.sshAgentPromptBehavior.valueChanges
      .pipe(
        concatMap((value) => this.desktopSettingsService.setSshAgentPromptBehavior(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    this.desktopSettingsService.sshAgentEnabled$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enabled) => {
        if (this.form.controls.enableSshAgent.value !== enabled) {
          this.form.controls.enableSshAgent.setValue(enabled);
        }
      });
  }

  protected async saveSshAgent() {
    await this.desktopSettingsService.setSshAgentEnabled(this.form.controls.enableSshAgent.value);
  }

  protected async saveDdgBrowserIntegration() {
    const enabled = this.form.controls.enableDuckDuckGoBrowserIntegration.value;
    await this.desktopAutofillSettingsService.setEnableDuckDuckGoBrowserIntegration(enabled);

    // Adding to cover users on a previous version of DDG
    await this.stateService.setEnableDuckDuckGoBrowserIntegration(enabled);

    const errorResult = await this.nativeMessagingManifestService.generateDuckDuckGo(enabled);
    if (errorResult !== null) {
      this.logService.error("Error in DDG browser integration: " + errorResult);
    }
  }

  protected async managePasskeyProvider() {
    try {
      if (!this.passkeyProviderState()?.enabled) {
        const enabled = await this.desktopAutofillService.requestEnableCredentialProvider();
        if (enabled !== undefined) {
          this.passkeyProviderState.set({ registered: true, enabled });
          return;
        }
      }
      await this.desktopAutofillService.openCredentialProviderSettings();
    } catch (e) {
      this.logService.error("Failed to manage passkey provider", e);
    }
  }

  protected async saveEnableAutotype() {
    await this.desktopAutotypeMvpService.setAutotypeEnabledState(
      this.form.controls.enableAutotype.value,
    );
    const currentShortcut = await firstValueFrom(
      this.desktopAutotypeMvpService.autotypeKeyboardShortcut$,
    );
    if (currentShortcut) {
      this.form.controls.autotypeShortcut.setValue(this.formatShortcut(currentShortcut));
    }
  }

  protected async saveAutotypeShortcut() {
    // disable the shortcut so that the user can't re-enter the existing
    // shortcut and trigger the feature during the settings menu.
    // it is not necessary to check if it's already enabled, because
    // the edit shortcut is only available if the feature is enabled
    // in the settings.
    await this.desktopAutotypeMvpService.setAutotypeEnabledState(false);

    const dialogRef = AutotypeShortcutComponent.open(this.dialogService);

    const newShortcutArray = await firstValueFrom(dialogRef.closed);

    await this.desktopAutotypeMvpService.setAutotypeEnabledState(true);

    if (!newShortcutArray) {
      return;
    }

    this.form.controls.autotypeShortcut.setValue(this.formatShortcut(newShortcutArray));
    await this.desktopAutotypeMvpService.setAutotypeKeyboardShortcutState(newShortcutArray);
  }

  protected async saveEnableAutotypeGa() {
    await this.desktopAutotypeService.setAutotypeEnabledState(
      this.form.controls.enableAutotypeGa.value,
    );
    const currentShortcut = await firstValueFrom(
      this.desktopAutotypeService.autotypeKeyboardShortcut$,
    );
    if (currentShortcut) {
      this.form.controls.autotypeGaShortcut.setValue(this.formatShortcut(currentShortcut));
    }
  }

  protected async saveAutotypeGaShortcut() {
    // disable the shortcut so that the user can't re-enter the existing
    // shortcut and trigger the feature during the settings menu.
    // it is not necessary to check if it's already enabled, because
    // the edit shortcut is only available if the feature is enabled
    // in the settings.
    await this.desktopAutotypeService.setAutotypeEnabledState(false);

    const dialogRef = AutotypeShortcutComponent.open(this.dialogService);

    const newShortcutArray = await firstValueFrom(dialogRef.closed);

    await this.desktopAutotypeService.setAutotypeEnabledState(true);

    if (!newShortcutArray) {
      return;
    }

    this.form.controls.autotypeGaShortcut.setValue(this.formatShortcut(newShortcutArray));
    await this.desktopAutotypeService.setAutotypeKeyboardShortcutState(newShortcutArray);
  }

  /**
   * Shows the passkey provider setting if the app is registered with the OS, and keeps its status
   * up to date when the window regains focus, e.g. after the user changes it in system settings.
   */
  private async loadPasskeyProviderSetting() {
    try {
      this.passkeyProviderState.set(
        await this.desktopAutofillService.refreshPasskeyProviderState(),
      );
    } catch (e) {
      this.logService.error("Failed to load passkey provider setting", e);
      return;
    }
    if (!this.showPasskeyProviderSetting()) {
      return;
    }

    fromEvent(window, "focus")
      .pipe(
        // Catch inside `switchMap` so one failed refresh doesn't stop later ones.
        switchMap(() =>
          from(this.desktopAutofillService.getPasskeyProviderState()).pipe(
            catchError((e: unknown) => {
              this.logService.error("Failed to refresh passkey provider state", e);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((state) => this.passkeyProviderState.set(state));
  }

  private formatShortcut(shortcut: string[] | null | undefined): string | null {
    return shortcut ? formatAutotypeShortcut(shortcut) : null;
  }
}
