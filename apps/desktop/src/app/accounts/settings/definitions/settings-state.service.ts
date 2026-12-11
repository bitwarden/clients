import { Injectable, Injector, computed, inject, runInInjectionContext } from "@angular/core";

import { SafeInjectionToken } from "@bitwarden/ui-common";

import {
  SettingsSearchEntry,
  SettingsSearchSection,
  SettingsSearchVisibility,
} from "../search/settings-search.registry";

import { SettingBinding, SettingDeclaration } from "./setting-definition";

/**
 * The sections `SettingsStateService` reads. The settings layout provides every page's sections;
 * this file can't import them, since the pages import the components that use the service.
 */
export const SETTINGS_SEARCH_SECTIONS = new SafeInjectionToken<readonly SettingsSearchSection[]>(
  "SETTINGS_SEARCH_SECTIONS",
);

interface BoundEntry {
  readonly entry: SettingsSearchEntry;
  readonly binding: SettingBinding;
}

type SettingTextKeys = Pick<SettingDeclaration, "labelKey" | "descriptionKey">;

function withBoundText(entry: SettingsSearchEntry, binding: SettingBinding): SettingsSearchEntry {
  return {
    ...entry,
    labelKey: binding.labelKey?.() ?? entry.labelKey,
    descriptionKey: binding.descriptionKey?.() ?? entry.descriptionKey,
  };
}

/**
 * Supplies each setting's text and whether its row is shown, from the sections' bindings, to
 * settings search and to the rows. Works from stored settings rather than the pages, so search
 * finds settings on pages that are not open.
 */
@Injectable()
export class SettingsStateService {
  private readonly injector = inject(Injector);
  private readonly sections: readonly SettingsSearchSection[] = inject(SETTINGS_SEARCH_SECTIONS);
  private readonly bound: readonly BoundEntry[] = this.sections.flatMap((section) => {
    const bindings = runInInjectionContext(this.injector, section.setup);
    return section.entries.map((entry) => ({ entry, binding: bindings[entry.id] ?? {} }));
  });

  private readonly indexById = new Map(this.bound.map(({ entry }, index) => [entry.id, index]));

  readonly entries = computed((): SettingsSearchEntry[] =>
    this.bound.map(({ entry, binding }) => withBoundText(entry, binding)),
  );

  /** A setting's label and description keys, with text that depends on the device or state. */
  readonly text = computed((): ((id: string) => SettingTextKeys | undefined) => {
    const byId = new Map(this.entries().map((entry) => [entry.id, entry]));
    return (id) => byId.get(id);
  });

  readonly isVisible = computed((): SettingsSearchVisibility => {
    const visible = this.bound.map(({ binding }) => binding.visible?.() ?? true);
    return (id) => {
      const index = this.indexById.get(id);
      return index != null && visible[index];
    };
  });
}
