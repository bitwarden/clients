import { Injectable, computed, inject } from "@angular/core";

import { SafeInjectionToken } from "@bitwarden/ui-common";

import { SettingsSearchEntry, settingsSearchEntry } from "../search/settings-search.registry";
import { SettingsPage } from "../settings-pages";

import { SettingDeclaration } from "./setting-definition";

/**
 * The pages `SettingsStateService` reads, in nav order. The settings layout provides every page;
 * this file can't import them, since the pages import the components that use the service.
 */
export const SETTINGS_STATE_PAGES = new SafeInjectionToken<readonly SettingsStatePage[]>(
  "SETTINGS_STATE_PAGES",
);

type SettingsStatePage = Pick<SettingsPage, "id" | "sections">;

/**
 * Supplies each setting's text and whether it is shown, from the sections' overrides, to settings
 * search, the pages and the components that render the settings. Works from the declarations
 * rather than the rendered pages, so search finds settings on pages that are not open.
 */
@Injectable()
export class SettingsStateService {
  private readonly pages: readonly SettingsStatePage[] = inject(SETTINGS_STATE_PAGES);
  // Field initializers run in the service's injection context, so the setups can call `inject`.
  private readonly bound = this.pages.flatMap((page) =>
    page.sections.flatMap((section) => {
      const overrides = section.setup?.() ?? {};
      return Object.entries(section.settings).map(([key, setting]) => ({
        entry: settingsSearchEntry(page.id, section, setting),
        overrides: overrides[key] ?? {},
      }));
    }),
  );

  /** Every setting, with the label and description keys its overrides supply. */
  private readonly resolved = computed((): SettingsSearchEntry[] =>
    this.bound.map(({ entry, overrides }) => ({
      ...entry,
      labelKey: overrides.labelKey?.() ?? entry.labelKey,
      descriptionKey: overrides.descriptionKey?.() ?? entry.descriptionKey,
    })),
  );

  /** A setting's label and description keys, with text that depends on the device or state. */
  readonly text = computed((): ((id: string) => SettingDeclaration | undefined) => {
    const byId = new Map(this.resolved().map((entry) => [entry.id, entry]));
    return (id) => byId.get(id);
  });

  readonly isVisible = computed((): ((id: string) => boolean) => {
    const shown = new Set(
      this.bound
        .filter(({ overrides }) => overrides.visible?.() ?? true)
        .map(({ entry }) => entry.id),
    );
    return (id) => shown.has(id);
  });

  /** The settings that are shown, which search can find. */
  readonly entries = computed((): SettingsSearchEntry[] => {
    const isVisible = this.isVisible();
    return this.resolved().filter((entry) => isVisible(entry.id));
  });
}
