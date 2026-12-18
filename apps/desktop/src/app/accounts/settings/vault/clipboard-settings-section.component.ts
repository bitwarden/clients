import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";
import { concatMap, filter } from "rxjs/operators";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { ClearClipboardDelay } from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { ClearClipboardDelaySetting } from "@bitwarden/common/autofill/types";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Option } from "@bitwarden/components";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSelectRowComponent } from "../shared/settings-select-row.component";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

export const CLIPBOARD_SETTINGS = {
  clearClipboard: {
    id: "clearClipboard",
    labelKey: "clearClipboard",
    descriptionKey: "clearClipboardDesc",
  },
  minimizeOnCopyToClipboard: {
    id: "minimizeOnCopyToClipboard",
    labelKey: "minimizeOnCopyToClipboard",
    descriptionKey: "minimizeOnCopyToClipboardDescVfo1",
  },
} satisfies Record<string, SettingDeclaration>;

/** The Clipboard card: when to clear the clipboard, and whether to minimize after copying. */
@Component({
  selector: "app-clipboard-settings-section",
  templateUrl: "clipboard-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSelectRowComponent, SettingsSwitchRowComponent],
})
export class ClipboardSettingsSectionComponent implements OnInit {
  protected readonly settings = CLIPBOARD_SETTINGS;

  private readonly accountService = inject(AccountService);
  private readonly autofillSettingsService = inject(AutofillSettingsServiceAbstraction);
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18nService = inject(I18nService);

  protected readonly clearClipboardOptions: Option<ClearClipboardDelaySetting>[] = [
    { label: this.i18nService.t("never"), value: ClearClipboardDelay.Never },
    { label: this.i18nService.t("tenSeconds"), value: ClearClipboardDelay.TenSeconds },
    { label: this.i18nService.t("twentySeconds"), value: ClearClipboardDelay.TwentySeconds },
    { label: this.i18nService.t("thirtySeconds"), value: ClearClipboardDelay.ThirtySeconds },
    { label: this.i18nService.t("oneMinute"), value: ClearClipboardDelay.OneMinute },
    { label: this.i18nService.t("twoMinutes"), value: ClearClipboardDelay.TwoMinutes },
    { label: this.i18nService.t("fiveMinutes"), value: ClearClipboardDelay.FiveMinutes },
  ];

  protected readonly form = this.formBuilder.nonNullable.group({
    clearClipboard: [null as ClearClipboardDelaySetting | null],
    minimizeOnCopyToClipboard: false,
  });

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        clearClipboard: this.autofillSettingsService.clearClipboardDelay$,
        minimizeOnCopyToClipboard: this.desktopSettingsService.minimizeOnCopy$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });

    this.form.controls.clearClipboard.valueChanges
      .pipe(
        filter((value) => value != null),
        concatMap((value) => this.autofillSettingsService.setClearClipboardDelay(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    this.form.controls.minimizeOnCopyToClipboard.valueChanges
      .pipe(
        concatMap((enabled) => this.saveMinOnCopyToClipboard(enabled)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private async saveMinOnCopyToClipboard(enabled: boolean) {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    await this.desktopSettingsService.setMinimizeOnCopy(enabled, userId);
  }
}
