import { SettingDeclaration, SettingsSection } from "../definitions/setting-definition";
import { SettingsPageId } from "../settings-pages";

/** A setting as search finds it. Its keywords include its section's heading. */
export interface SettingsSearchEntry extends SettingDeclaration {
  readonly page: SettingsPageId;
}

/** A settings section and the page that shows it. */
export interface SettingsSearchSection extends SettingsSection {
  readonly page: SettingsPageId;
}

/**
 * Collects the sections of every page, in page and section order, which with the settings' order is
 * the tiebreak order of search results.
 */
export function collectSettingsSearch(
  pages: readonly { readonly id: SettingsPageId; readonly sections: readonly SettingsSection[] }[],
): SettingsSearchSection[] {
  return pages.flatMap((page) => page.sections.map((section) => ({ ...section, page: page.id })));
}

/** The search entry of `setting`, one of `section`'s settings. */
export function settingsSearchEntry(
  section: SettingsSearchSection,
  setting: SettingDeclaration,
): SettingsSearchEntry {
  return {
    ...setting,
    page: section.page,
    keywords: [section.headingKey, ...(setting.keywords ?? [])],
  };
}
