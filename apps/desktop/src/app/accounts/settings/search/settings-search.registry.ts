import { SettingBinding, SettingsSection, settingsRowId } from "../definitions/setting-definition";
import { SettingsPageId } from "../settings-pages";

export interface SettingsSearchEntry {
  readonly id: string;
  readonly page: SettingsPageId;
  /** i18n key of the row's visible label. */
  readonly labelKey: string;
  /** i18n key of the row's visible description, if any. */
  readonly descriptionKey?: string;
  /** i18n keys of extra searchable text: the card heading, alternate labels, and localized synonyms. */
  readonly keywords?: readonly string[];
  /** DOM id of the row element, used to scroll to and focus the row. */
  readonly rowId: string;
}

/** Decides whether a setting row is currently shown. */
export type SettingsSearchVisibility = (entryId: string) => boolean;

export type SettingsSearchTranslate = (key: string) => string;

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
        rowId: settingsRowId(setting.id),
      })),
      setup: section.setup ?? (() => ({})),
    })),
  );
}
