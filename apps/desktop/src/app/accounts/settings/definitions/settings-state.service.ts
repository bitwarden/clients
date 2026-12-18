import { Injectable, Injector, computed, inject, runInInjectionContext } from "@angular/core";

import { SafeInjectionToken } from "@bitwarden/ui-common";

import { SettingsSearchEntry, SettingsSearchVisibility } from "../search/settings-search.registry";

/**
 * The settings `SettingsStateService` reads. The settings layout provides every page's settings;
 * this file can't import them, since the pages import the components that use the service.
 */
export const SETTINGS_SEARCH_ENTRIES = new SafeInjectionToken<readonly SettingsSearchEntry[]>(
  "SETTINGS_SEARCH_ENTRIES",
);

/**
 * Supplies each setting's text and whether its row is shown, from the settings' bindings, to
 * settings search and to the rows. Works from stored settings rather than the pages, so search
 * finds settings on pages that are not open.
 */
@Injectable()
export class SettingsStateService {
  private readonly injector = inject(Injector);
  private readonly settings: readonly SettingsSearchEntry[] = inject(SETTINGS_SEARCH_ENTRIES);
  private readonly bound = this.settings.map((entry) => ({
    entry,
    binding: entry.setup ? runInInjectionContext(this.injector, entry.setup) : {},
  }));

  /** Every setting, with the label and description keys its binding supplies. */
  private readonly resolved = computed((): SettingsSearchEntry[] =>
    this.bound.map(({ entry, binding }) => ({
      ...entry,
      labelKey: binding.labelKey?.() ?? entry.labelKey,
      descriptionKey: binding.descriptionKey?.() ?? entry.descriptionKey,
    })),
  );

  /** A setting's label and description keys, with text that depends on the device or state. */
  readonly text = computed((): ((id: string) => SettingsSearchEntry | undefined) => {
    const byId = new Map(this.resolved().map((entry) => [entry.id, entry]));
    return (id) => byId.get(id);
  });

  readonly isVisible = computed((): SettingsSearchVisibility => {
    const shown = new Set(
      this.bound.filter(({ binding }) => binding.visible?.() ?? true).map(({ entry }) => entry.id),
    );
    return (id) => shown.has(id);
  });

  /** The settings whose rows are shown, which search can find. */
  readonly entries = computed((): SettingsSearchEntry[] => {
    const isVisible = this.isVisible();
    return this.resolved().filter((entry) => isVisible(entry.id));
  });
}
