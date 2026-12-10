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
import { combineLatest, firstValueFrom, of } from "rxjs";
import { concatMap, filter, switchMap } from "rxjs/operators";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { ClearClipboardDelay } from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { ClearClipboardDelaySetting } from "@bitwarden/common/autofill/types";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import {
  ButtonModule,
  FormFieldModule,
  Option,
  SelectModule,
  SwitchComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingsGroupComponent } from "../shared/settings-group.component";
import { SettingsSelectRowComponent } from "../shared/settings-select-row.component";
import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

@Component({
  templateUrl: "vault-settings.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    SelectModule,
    SettingsGroupComponent,
    SettingsSelectRowComponent,
    SettingsSwitchStateComponent,
    SwitchComponent,
    TypographyModule,
  ],
})
export class VaultSettingsComponent implements OnInit {
  private readonly accountService = inject(AccountService);
  private readonly autofillSettingsService = inject(AutofillSettingsServiceAbstraction);
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18nService = inject(I18nService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly syncService = inject(SyncService);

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
  protected readonly formValue = signal(this.form.value);

  protected readonly syncing = signal(false);
  private readonly lastSync = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) => (account == null ? of(null) : this.syncService.lastSync$(account.id))),
    ),
    { initialValue: null },
  );
  protected readonly lastSyncText = computed(() => {
    const last = this.lastSync();
    return last
      ? new Intl.DateTimeFormat(this.i18nService.translationLocale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(last)
      : this.i18nService.t("never");
  });

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        clearClipboard: this.autofillSettingsService.clearClipboardDelay$,
        minimizeOnCopyToClipboard: this.desktopSettingsService.minimizeOnCopy$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });
    this.formValue.set(this.form.value);

    this.form.controls.clearClipboard.valueChanges
      .pipe(
        filter((value) => value != null),
        concatMap((value) => this.autofillSettingsService.setClearClipboardDelay(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  protected async syncNow() {
    this.syncing.set(true);
    try {
      await this.syncService.fullSync(true, true);
      this.platformUtilsService.showToast("success", "", this.i18nService.t("syncingComplete"));
    } catch {
      this.platformUtilsService.showToast("error", "", this.i18nService.t("syncingFailed"));
    } finally {
      this.syncing.set(false);
    }
  }

  protected async saveMinOnCopyToClipboard() {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    await this.desktopSettingsService.setMinimizeOnCopy(
      this.form.controls.minimizeOnCopyToClipboard.value,
      userId,
    );
  }
}
