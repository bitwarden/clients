import { Injectable, Injector, computed, inject, runInInjectionContext } from "@angular/core";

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
 * Supplies each setting's text and whether its row is shown, from the settings' bindings, to the
 * pages and the rows.
 */
@Injectable()
export class SettingsStateService {
  private readonly injector = inject(Injector);
  private readonly sections: readonly SettingsSection[] = inject(SETTINGS_SECTIONS);
  private readonly bound = this.sections
    .flatMap((section) => section.settings)
    .map((setting) => ({
      setting,
      binding: setting.setup ? runInInjectionContext(this.injector, setting.setup) : {},
    }));

  /** A setting's label and description keys, with text that depends on the device or state. */
  readonly text = computed((): ((id: string) => SettingDeclaration | undefined) => {
    const byId = new Map(
      this.bound.map(({ setting, binding }) => [
        setting.id,
        {
          ...setting,
          labelKey: binding.labelKey?.() ?? setting.labelKey,
          descriptionKey: binding.descriptionKey?.() ?? setting.descriptionKey,
        },
      ]),
    );
    return (id) => byId.get(id);
  });

  readonly isVisible = computed((): ((id: string) => boolean) => {
    const shown = new Set(
      this.bound
        .filter(({ binding }) => binding.visible?.() ?? true)
        .map(({ setting }) => setting.id),
    );
    return (id) => shown.has(id);
  });
}
