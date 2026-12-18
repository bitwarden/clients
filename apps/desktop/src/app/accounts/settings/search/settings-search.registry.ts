import { SettingDeclaration, SettingsSection } from "../definitions/setting-definition";
import { SettingsPageId } from "../settings-pages";

/** A setting as search finds it. Its keywords include its section's heading. */
export interface SettingsSearchEntry extends SettingDeclaration {
  readonly page: SettingsPageId;
}

/** The search entry of `setting`, one of the settings of `section` on page `page`. */
export function settingsSearchEntry(
  page: SettingsPageId,
  section: SettingsSection,
  setting: SettingDeclaration,
): SettingsSearchEntry {
  return {
    ...setting,
    page,
    keywords: [section.headingKey, ...(setting.keywords ?? [])],
  };
}
