import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";
import { concatMap, filter } from "rxjs/operators";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Theme, ThemeTypes } from "@bitwarden/common/platform/enums/theme-type.enum";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { Option, SegmentedCardComponent } from "@bitwarden/components";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSelectRowComponent } from "../shared/settings-select-row.component";

export const APPEARANCE_SETTINGS = {
  theme: {
    id: "theme",
    labelKey: "theme",
    descriptionKey: "themeDescVfo1",
    keywords: ["settingsSearchKeywordsThemeVfo1"],
  },
  language: { id: "language", labelKey: "language", descriptionKey: "languageDescVfo1" },
} satisfies Record<string, SettingDeclaration>;

/** The Appearance card: theme and language. */
@Component({
  selector: "app-appearance-settings-section",
  templateUrl: "appearance-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, SegmentedCardComponent, SettingsSelectRowComponent],
})
export class AppearanceSettingsSectionComponent implements OnInit {
  protected readonly settings = APPEARANCE_SETTINGS;

  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18nService = inject(I18nService);
  private readonly themeStateService = inject(ThemeStateService);

  protected readonly themeOptions: Option<Theme>[] = [
    { label: this.i18nService.t("default"), value: ThemeTypes.System },
    { label: this.i18nService.t("light"), value: ThemeTypes.Light },
    { label: this.i18nService.t("dark"), value: ThemeTypes.Dark },
  ];
  protected readonly localeOptions = this.buildLocaleOptions();

  protected readonly form = this.formBuilder.nonNullable.group({
    theme: [null as Theme | null],
    language: [null as string | null],
  });

  async ngOnInit() {
    const { theme, locale } = await firstValueFrom(
      combineLatest({
        theme: this.themeStateService.selectedTheme$,
        locale: this.i18nService.userSetLocale$,
      }),
    );
    this.form.setValue({ theme, language: locale ?? null }, { emitEvent: false });

    this.form.controls.theme.valueChanges
      .pipe(
        filter((value) => value != null),
        concatMap((value) => this.themeStateService.setSelectedTheme(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    this.form.controls.language.valueChanges
      .pipe(
        concatMap((value) => this.i18nService.setLocale(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private buildLocaleOptions(): Option<string | null>[] {
    const options = this.i18nService.supportedTranslationLocales.map((locale) => ({
      label: this.i18nService.localeNames.has(locale)
        ? `${locale} - ${this.i18nService.localeNames.get(locale)}`
        : locale,
      value: locale as string | null,
    }));
    options.sort(Utils.getSortFunction(this.i18nService, "label"));
    return [{ label: this.i18nService.t("default"), value: null }, ...options];
  }
}
