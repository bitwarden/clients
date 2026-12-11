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
import { combineLatest, firstValueFrom } from "rxjs";
import { switchMap } from "rxjs/operators";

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
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import {
  DialogService,
  FormFieldModule,
  LinkModule,
  SwitchComponent,
  SegmentedCardComponent,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopAutotypeMvpService } from "../../../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../../../autofill/services/desktop-autotype.service";
import { DesktopPremiumUpgradePromptService } from "../../../../billing/services/desktop-premium-upgrade-prompt.service";
import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

import { autotypeVisibility$ } from "./integration-settings";

/**
 * The Autotype card. Shows the MVP or the GA setting, depending on the feature flags, with the
 * keyboard shortcut and a link to edit it. Requires premium.
 */
@Component({
  selector: "app-autotype-section",
  templateUrl: "autotype-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: PremiumUpgradePromptService, useClass: DesktopPremiumUpgradePromptService },
  ],
  imports: [
    SegmentedCardComponent,
    FormFieldModule,
    I18nPipe,
    LinkModule,
    PremiumBadgeComponent,
    ReactiveFormsModule,
    SettingsSwitchStateComponent,
    SwitchComponent,
  ],
})
export class AutotypeSectionComponent implements OnInit {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly desktopAutotypeMvpService = inject(DesktopAutotypeMvpService);
  private readonly desktopAutotypeService = inject(DesktopAutotypeService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogService = inject(DialogService);
  private readonly formBuilder = inject(FormBuilder);

  private readonly device = inject(PlatformUtilsService).getDevice();

  private readonly autotypeVisibility = toSignal(
    autotypeVisibility$(inject(ConfigService), this.device),
    { initialValue: { mvp: false, ga: false } },
  );
  protected readonly showEnableAutotype = computed(() => this.autotypeVisibility().mvp);
  protected readonly showEnableAutotypeGa = computed(() => this.autotypeVisibility().ga);

  protected readonly form = this.formBuilder.nonNullable.group({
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
    const { autotypeShortcut, autotypeGaShortcut, ...values } = await firstValueFrom(
      combineLatest({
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
    if (this.device !== DeviceType.WindowsDesktop) {
      return;
    }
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

  private formatShortcut(shortcut: string[] | null | undefined): string | null {
    return shortcut ? formatAutotypeShortcut(shortcut) : null;
  }
}
