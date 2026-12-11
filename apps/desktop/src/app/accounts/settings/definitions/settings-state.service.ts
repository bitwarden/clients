import { Injectable, Injector, computed, inject, runInInjectionContext } from "@angular/core";

import { SafeInjectionToken } from "@bitwarden/ui-common";

import {
  SettingsSearchEntry,
  SettingsSearchSection,
  SettingsSearchVisibility,
} from "../search/settings-search.registry";

/**
 * The sections `SettingsStateService` reads. The settings layout provides every page's sections;
 * this file can't import them, since the pages import the components that use the service.
 */
export const SETTINGS_SEARCH_SECTIONS = new SafeInjectionToken<readonly SettingsSearchSection[]>(
  "SETTINGS_SEARCH_SECTIONS",
);

/**
 * Supplies each setting's text and whether its row is shown, from the sections' bindings, to
 * settings search and to the rows. Works from stored settings rather than the pages, so search
 * finds settings on pages that are not open.
 */
@Injectable()
export class SettingsStateService {
  private readonly injector = inject(Injector);
  private readonly sections: readonly SettingsSearchSection[] = inject(SETTINGS_SEARCH_SECTIONS);
  private readonly bound = this.sections.flatMap((section) => {
    const bindings = runInInjectionContext(this.injector, section.setup);
    return section.entries.map((entry) => ({ entry, binding: bindings[entry.id] ?? {} }));
  });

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
