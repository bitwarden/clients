import { Signal, computed, inject } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsStateService } from "../definitions/settings-state.service";

/** A setting row's translated text. */
export interface SettingText {
  readonly label: Signal<string>;
  readonly description: Signal<string | undefined>;
}

/**
 * The translated label and description of `setting`, using the keys its binding supplies and the
 * declared keys otherwise. Call it in an injection context, e.g. a field initializer.
 */
export function settingText(setting: Signal<SettingDeclaration>): SettingText {
  const i18nService = inject(I18nService);
  const settingsState = inject(SettingsStateService);
  const keys = computed(() => settingsState.text()(setting().id) ?? setting());
  return {
    label: computed(() => i18nService.t(keys().labelKey)),
    description: computed(() => {
      const key = keys().descriptionKey;
      return key == null ? undefined : i18nService.t(key);
    }),
  };
}
