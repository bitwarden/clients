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
import { map, switchMap } from "rxjs/operators";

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
  SegmentedCardComponent,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopAutotypeMvpService } from "../../../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../../../autofill/services/desktop-autotype.service";
import { DesktopPremiumUpgradePromptService } from "../../../../billing/services/desktop-premium-upgrade-prompt.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

import { autotypeVisibility$ } from "./integration-settings";

export const AUTOTYPE_SETTINGS = {
  autotype: {
    id: "autotype",
    labelKey: "enableAutotypeShortcutPreviewVfo1",
    descriptionKey: "enableAutotypeShortcutDescription",
    keywords: ["settingsSearchKeywordsAutotypeVfo1"],
  },
  autotypeGa: {
    id: "autotypeGa",
    labelKey: "enableAutotypeGaShortcut",
    descriptionKey: "enableAutotypeShortcutDescription",
    keywords: ["settingsSearchKeywordsAutotypeVfo1"],
  },
} satisfies Record<string, SettingDeclaration>;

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
    FormFieldModule,
    I18nPipe,
    LinkModule,
    PremiumBadgeComponent,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SettingsSwitchRowComponent,
  ],
})
export class AutotypeSectionComponent implements OnInit {
  protected readonly settings = AUTOTYPE_SETTINGS;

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
    enableAutotypeGa: this.formBuilder.nonNullable.control<boolean>({
      value: false,
      disabled: true,
    }),
  });
  protected readonly formValue = signal(this.form.value);

  protected readonly autotypeShortcut = toSignal(
    this.desktopAutotypeMvpService.autotypeKeyboardShortcut$.pipe(
      map((shortcut) => formatAutotypeShortcut(shortcut)),
    ),
    { initialValue: null },
  );
  protected readonly autotypeGaShortcut = toSignal(
    this.desktopAutotypeService.autotypeKeyboardShortcut$.pipe(
      map((shortcut) => formatAutotypeShortcut(shortcut)),
    ),
    { initialValue: null },
  );

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        enableAutotype: this.desktopAutotypeMvpService.autotypeEnabledUserSetting$,
        enableAutotypeGa: this.desktopAutotypeService.autotypeEnabledUserSetting$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });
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

    await this.desktopAutotypeMvpService.setAutotypeKeyboardShortcutState(newShortcutArray);
  }

  protected async saveEnableAutotypeGa() {
    await this.desktopAutotypeService.setAutotypeEnabledState(
      this.form.controls.enableAutotypeGa.value,
    );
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

    await this.desktopAutotypeService.setAutotypeKeyboardShortcutState(newShortcutArray);
  }
}
