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
import { FormBuilder } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";
import { concatMap, map, switchMap } from "rxjs/operators";

import { PremiumBadgeComponent } from "@bitwarden/angular/billing/components/premium-badge";
import {
  AutotypeShortcutComponent,
  formatAutotypeShortcut,
} from "@bitwarden/angular/desktop-native/components/autotype-shortcut.component";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DialogService, FormFieldModule, LinkModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopAutotypeMvpService } from "../../../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../../../autofill/services/desktop-autotype.service";
import { DesktopPremiumUpgradePromptService } from "../../../../billing/services/desktop-premium-upgrade-prompt.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

import { AutotypeVisibility, autotypeVisibility$ } from "./integration-settings";

/** Whether the autotype setting `kind` is shown. Call it in an injection context. */
function autotypeShown(kind: keyof AutotypeVisibility) {
  return toSignal(
    autotypeVisibility$(inject(ConfigService), inject(PlatformUtilsService).getDevice()).pipe(
      map((visibility) => visibility[kind]),
    ),
    { initialValue: false },
  );
}

export const AUTOTYPE_SETTINGS = {
  autotype: {
    id: "autotype",
    labelKey: "enableAutotypeShortcutPreviewVfo1",
    descriptionKey: "enableAutotypeShortcutDescription",
    keywords: ["settingsSearchKeywordsAutotypeVfo1"],
    setup: () => ({ visible: autotypeShown("mvp") }),
  },
  autotypeGa: {
    id: "autotypeGa",
    labelKey: "enableAutotypeGaShortcut",
    descriptionKey: "enableAutotypeShortcutDescription",
    keywords: ["settingsSearchKeywordsAutotypeVfo1"],
    setup: () => ({ visible: autotypeShown("ga") }),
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

  protected readonly isVisible = inject(SettingsStateService).isVisible;

  protected readonly form = this.formBuilder.nonNullable.group({
    autotype: this.formBuilder.nonNullable.control<boolean>({ value: false, disabled: true }),
    autotypeGa: this.formBuilder.nonNullable.control<boolean>({ value: false, disabled: true }),
  });
  private readonly hasPremium = signal(false);
  private readonly values = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.getRawValue())),
    { initialValue: this.form.getRawValue() },
  );
  /** Each switch's shortcut hint is shown while the switch is on, with premium. */
  protected readonly showHint = computed(() => ({
    autotype: this.hasPremium() && this.values().autotype,
    autotypeGa: this.hasPremium() && this.values().autotypeGa,
  }));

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

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        autotype: this.desktopAutotypeMvpService.autotypeEnabledUserSetting$,
        autotypeGa: this.desktopAutotypeService.autotypeEnabledUserSetting$,
      }),
    );
    this.form.setValue(values);

    this.form.controls.autotype.valueChanges
      .pipe(
        concatMap((enabled) => this.saveEnableAutotype(enabled)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
    this.form.controls.autotypeGa.valueChanges
      .pipe(
        concatMap((enabled) => this.saveEnableAutotypeGa(enabled)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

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
          // Without emitting, so enabling doesn't save the loaded values again.
          this.form.controls.autotype.enable({ emitEvent: false }); // MVP, delete with PM-41067
          this.form.controls.autotypeGa.enable({ emitEvent: false });
          this.hasPremium.set(true);
        }
      });
  }

  private async saveEnableAutotype(enabled: boolean) {
    await this.desktopAutotypeMvpService.setAutotypeEnabledState(enabled);
  }

  protected async editAutotypeShortcut() {
    // Pauses autotype so typing the current shortcut in the dialog doesn't trigger it.
    await this.desktopAutotypeMvpService.setAutotypeEnabledState(false);

    const dialogRef = AutotypeShortcutComponent.open(this.dialogService);

    const newShortcutArray = await firstValueFrom(dialogRef.closed);

    await this.desktopAutotypeMvpService.setAutotypeEnabledState(true);

    if (!newShortcutArray) {
      return;
    }

    await this.desktopAutotypeMvpService.setAutotypeKeyboardShortcutState(newShortcutArray);
  }

  private async saveEnableAutotypeGa(enabled: boolean) {
    await this.desktopAutotypeService.setAutotypeEnabledState(enabled);
  }

  protected async editAutotypeGaShortcut() {
    // Pauses autotype so typing the current shortcut in the dialog doesn't trigger it.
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
