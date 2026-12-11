import {
  Injectable,
  InjectionToken,
  Injector,
  computed,
  inject,
  runInInjectionContext,
} from "@angular/core";

import { SettingBinding, SettingCopy } from "../definitions/setting-definition";
import { SETTINGS_PAGES } from "../settings-pages";

import {
  SettingsSearchEntry,
  SettingsSearchSection,
  SettingsSearchVisibility,
  collectSettingsSearch,
} from "./settings-search.registry";

/** The searchable sections of every settings page. */
export const SETTINGS_SEARCH_SECTIONS = new InjectionToken<readonly SettingsSearchSection[]>(
  "SETTINGS_SEARCH_SECTIONS",
  { factory: () => collectSettingsSearch(SETTINGS_PAGES) },
);

interface BoundEntry {
  readonly entry: SettingsSearchEntry;
  readonly binding: SettingBinding;
}

function withCopy(entry: SettingsSearchEntry, copy: SettingCopy): SettingsSearchEntry {
  return {
    ...entry,
    labelKey: copy.labelKey ?? entry.labelKey,
    descriptionKey: copy.descriptionKey ?? entry.descriptionKey,
  };
}

/**
 * Supplies settings search with its entries and with which setting rows are shown, from the
 * sections' search bindings. Works from stored settings rather than the pages, so it finds
 * settings on pages that are not open.
 */
@Injectable()
export class SettingsSearchStateService {
  private readonly injector = inject(Injector);
  private readonly bound: readonly BoundEntry[] = inject(SETTINGS_SEARCH_SECTIONS).flatMap(
    (section) => {
      const bindings = runInInjectionContext(this.injector, section.setup);
      return section.entries.map((entry) => ({ entry, binding: bindings[entry.id] ?? {} }));
    },
  );

  private readonly indexById = new Map(this.bound.map(({ entry }, index) => [entry.id, index]));

  readonly entries = computed((): SettingsSearchEntry[] =>
    this.bound.map(({ entry, binding }) => withCopy(entry, binding.copy?.() ?? {})),
  );

  readonly isVisible = computed((): SettingsSearchVisibility => {
    const visible = this.bound.map(({ binding }) => binding.visible?.() ?? true);
    return (id) => {
      const index = this.indexById.get(id);
      return index != null && visible[index];
    };
  });
}
