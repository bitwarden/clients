import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";
import { concatMap, filter } from "rxjs/operators";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Theme, ThemeTypes } from "@bitwarden/common/platform/enums/theme-type.enum";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { FormFieldModule, Option, SelectModule, SwitchComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingsGroupComponent } from "../shared/settings-group.component";
import { SettingsSelectRowComponent } from "../shared/settings-select-row.component";
import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

import { runInBackgroundDescriptionKey, showOpenAtLogin } from "./startup-settings";

@Component({
  templateUrl: "general-settings.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    SelectModule,
    SettingsGroupComponent,
    SettingsSelectRowComponent,
    SettingsSwitchStateComponent,
    SwitchComponent,
  ],
})
export class GeneralSettingsComponent implements OnInit {
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly domainSettingsService = inject(DomainSettingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18nService = inject(I18nService);
  private readonly messagingService = inject(MessagingService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly themeStateService = inject(ThemeStateService);
  private readonly vaultCopyButtonsService = inject(VaultCopyButtonsService);

  protected readonly showOpenAtLoginOption = showOpenAtLogin();
  protected readonly runInBackgroundDescKey = runInBackgroundDescriptionKey(
    this.platformUtilsService.getDevice(),
  );

  protected readonly themeOptions: Option<Theme>[] = [
    { label: this.i18nService.t("default"), value: ThemeTypes.System },
    { label: this.i18nService.t("light"), value: ThemeTypes.Light },
    { label: this.i18nService.t("dark"), value: ThemeTypes.Dark },
  ];
  protected readonly localeOptions = this.buildLocaleOptions();

  protected readonly form = this.formBuilder.nonNullable.group({
    theme: [null as Theme | null],
    locale: [null as string | null],
    enableFavicons: false,
    showQuickCopyActions: false,
    runInBackground: false,
    openAtLogin: false,
  });
  protected readonly formValue = signal(this.form.value);

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    const { locale, ...values } = await firstValueFrom(
      combineLatest({
        theme: this.themeStateService.selectedTheme$,
        locale: this.i18nService.userSetLocale$,
        enableFavicons: this.domainSettingsService.showFavicons$,
        showQuickCopyActions: this.vaultCopyButtonsService.showQuickCopyActions$,
        runInBackground: this.desktopSettingsService.runInBackground$,
        openAtLogin: this.desktopSettingsService.openAtLogin$,
      }),
    );
    this.form.setValue({ ...values, locale: locale ?? null }, { emitEvent: false });
    this.formValue.set(this.form.value);

    this.form.controls.theme.valueChanges
      .pipe(
        filter((value) => value != null),
        concatMap((value) => this.themeStateService.setSelectedTheme(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    this.form.controls.locale.valueChanges
      .pipe(
        concatMap((value) => this.i18nService.setLocale(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  protected async saveFavicons() {
    await this.domainSettingsService.setShowFavicons(this.form.controls.enableFavicons.value);
    this.messagingService.send("refreshCiphers");
  }

  protected async saveQuickCopyActions() {
    await this.vaultCopyButtonsService.setShowQuickCopyActions(
      this.form.controls.showQuickCopyActions.value,
    );
  }

  protected async saveRunInBackground() {
    await this.desktopSettingsService.setRunInBackground(this.form.controls.runInBackground.value);
  }

  protected async saveOpenAtLogin() {
    await this.desktopSettingsService.setOpenAtLogin(this.form.controls.openAtLogin.value);
    // TODO: Ideally DesktopSettingsService.openAtLogin$ could be subscribed to directly rather than sending a message
    this.messagingService.send(
      this.form.controls.openAtLogin.value ? "addOpenAtLogin" : "removeOpenAtLogin",
    );
  }

  private buildLocaleOptions(): Option<string | null>[] {
    const localeOptions: (Option<string | null> & { label: string })[] = [];
    this.i18nService.supportedTranslationLocales.forEach((locale) => {
      let name = locale;
      if (this.i18nService.localeNames.has(locale)) {
        name += " - " + this.i18nService.localeNames.get(locale);
      }
      localeOptions.push({ label: name, value: locale });
    });
    localeOptions.sort(Utils.getSortFunction(this.i18nService, "label"));
    localeOptions.splice(0, 0, { label: this.i18nService.t("default"), value: null });
    return localeOptions;
  }
}
