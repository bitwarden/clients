import {
  SettingBinding,
  SettingDeclaration,
  SettingsSection,
} from "../definitions/setting-definition";
import { SettingsPageId } from "../settings-pages";

/** A setting as search finds it. Its keywords include its section's heading. */
export interface SettingsSearchEntry extends SettingDeclaration {
  readonly page: SettingsPageId;
}

/** Decides whether a setting row is currently shown. */
export type SettingsSearchVisibility = (entryId: string) => boolean;

/** The search entries of one section, and how to read their search bindings. */
export interface SettingsSearchSection {
  readonly entries: readonly SettingsSearchEntry[];
  /** Runs in an injection context and returns the entries' bindings by id. */
  readonly setup: () => Readonly<Record<string, SettingBinding>>;
}

/**
 * Collects the searchable settings of every page, in page, section and row order, which is the
 * tiebreak order of search results.
 */
export function collectSettingsSearch(
  pages: readonly { readonly id: SettingsPageId; readonly sections: readonly SettingsSection[] }[],
): SettingsSearchSection[] {
  return pages.flatMap((page) =>
    page.sections.map((section): SettingsSearchSection => ({
      entries: section.settings.map((setting) => ({
        ...setting,
        page: page.id,
        keywords: [section.headingKey, ...(setting.keywords ?? [])],
      })),
      setup: section.setup ?? (() => ({})),
    })),
  );
}
