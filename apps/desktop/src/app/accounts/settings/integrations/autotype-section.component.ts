import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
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
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DialogService, FormFieldModule, LinkModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopAutotypeMvpService } from "../../../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../../../autofill/services/desktop-autotype.service";
import { DesktopPremiumUpgradePromptService } from "../../../../billing/services/desktop-premium-upgrade-prompt.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchComponent } from "../shared/settings-switch.component";

export const AUTOTYPE_SETTINGS = {
  autotype: {
    id: "autotype",
    labelKey: "enableAutotypeShortcutPreviewVfo1",
    descriptionKey: "enableAutotypeShortcutDescription",
    keywords: ["settingsSearchKeywordsAutotype"],
  },
  autotypeGa: {
    id: "autotypeGa",
    labelKey: "enableAutotypeGaShortcut",
    descriptionKey: "enableAutotypeShortcutDescription",
    keywords: ["settingsSearchKeywordsAutotype"],
  },
} satisfies Record<string, SettingDeclaration>;

/**
 * The Autotype section. The section's setup shows the MVP or the GA setting, depending on the
 * feature flags. Each has the keyboard shortcut and a link to edit it, and requires premium.
 */
@Component({
  selector: "app-autotype-section",
  templateUrl: "autotype-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: PremiumUpgradePromptService, useClass: DesktopPremiumUpgradePromptService },
  ],
  imports: [FormFieldModule, I18nPipe, LinkModule, PremiumBadgeComponent, SettingsSwitchComponent],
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

  protected readonly form = this.formBuilder.nonNullable.group({
    autotype: this.formBuilder.nonNullable.control<boolean>({ value: false, disabled: true }),
    autotypeGa: this.formBuilder.nonNullable.control<boolean>({ value: false, disabled: true }),
  });
  /**
   * `form.value` as a signal. Excludes disabled controls, so the shortcut hint stays hidden
   * without premium. Writes with `emitEvent: false` skip it, so set it after them.
   */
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

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        autotype: this.desktopAutotypeMvpService.autotypeEnabledUserSetting$,
        autotypeGa: this.desktopAutotypeService.autotypeEnabledUserSetting$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });
    this.formValue.set(this.form.value);

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formValue.set(this.form.value));
    this.form.controls.autotype.valueChanges
      .pipe(
        concatMap((enabled) => this.desktopAutotypeMvpService.setAutotypeEnabledState(enabled)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
    this.form.controls.autotypeGa.valueChanges
      .pipe(
        concatMap((enabled) => this.desktopAutotypeService.setAutotypeEnabledState(enabled)),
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
          this.form.controls.autotype.enable({ emitEvent: false }); // MVP, delete with PM-41067
          this.form.controls.autotypeGa.enable({ emitEvent: false });
          this.formValue.set(this.form.value);
        }
      });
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
