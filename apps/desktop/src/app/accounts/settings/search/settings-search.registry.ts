import { SettingDeclaration, SettingsSection } from "../definitions/setting-definition";
import { SettingsPageId } from "../settings-pages";

/** A setting as search finds it. Its keywords include its section's heading. */
export interface SettingsSearchEntry extends SettingDeclaration {
  readonly page: SettingsPageId;
}

/** Decides whether a setting row is currently shown. */
export type SettingsSearchVisibility = (entryId: string) => boolean;

/**
 * Collects the searchable settings of every page, in page, section and row order, which is the
 * tiebreak order of search results.
 */
export function collectSettingsSearch(
  pages: readonly { readonly id: SettingsPageId; readonly sections: readonly SettingsSection[] }[],
): SettingsSearchEntry[] {
  return pages.flatMap((page) =>
    page.sections.flatMap((section) =>
      section.settings.map((setting) => ({
        ...setting,
        page: page.id,
        keywords: [section.headingKey, ...(setting.keywords ?? [])],
      })),
    ),
  );
}
