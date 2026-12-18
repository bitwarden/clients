import { Injectable, computed, inject } from "@angular/core";

import { SafeInjectionToken } from "@bitwarden/ui-common";

import { SettingDeclaration, SettingsSection } from "./setting-definition";

/**
 * The sections `SettingsStateService` reads. The settings layout provides every page's sections;
 * this file can't import them, since the pages import the components that use the service.
 */
export const SETTINGS_SECTIONS = new SafeInjectionToken<readonly SettingsSection[]>(
  "SETTINGS_SECTIONS",
);

/**
 * Supplies each setting's text and whether it is shown, from the sections' overrides, to the pages
 * and the components that render the settings.
 */
@Injectable()
export class SettingsStateService {
  private readonly sections: readonly SettingsSection[] = inject(SETTINGS_SECTIONS);
  // Field initializers run in the service's injection context, so the setups can call `inject`.
  private readonly bound = this.sections.flatMap((section) => {
    const overrides = section.setup?.() ?? {};
    return Object.entries(section.settings).map(([key, setting]) => ({
      setting,
      overrides: overrides[key] ?? {},
    }));
  });

  /** A setting's label and description keys, with text that depends on the device or state. */
  readonly text = computed((): ((id: string) => SettingDeclaration | undefined) => {
    const byId = new Map(
      this.bound.map(({ setting, overrides }) => [
        setting.id,
        {
          ...setting,
          labelKey: overrides.labelKey?.() ?? setting.labelKey,
          descriptionKey: overrides.descriptionKey?.() ?? setting.descriptionKey,
        },
      ]),
    );
    return (id) => byId.get(id);
  });

  readonly isVisible = computed((): ((id: string) => boolean) => {
    const shown = new Set(
      this.bound
        .filter(({ overrides }) => overrides.visible?.() ?? true)
        .map(({ setting }) => setting.id),
    );
    return (id) => shown.has(id);
  });
}
