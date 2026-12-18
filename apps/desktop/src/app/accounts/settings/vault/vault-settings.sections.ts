import { SettingsSection, settingsSection } from "../definitions/setting-definition";

import {
  CLIPBOARD_SETTINGS,
  ClipboardSettingsSectionComponent,
} from "./clipboard-settings-section.component";
import { SYNC_SETTINGS, SyncSettingsSectionComponent } from "./sync-settings-section.component";

export const VAULT_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  settingsSection({
    id: "sync",
    headingKey: "syncHeader",
    component: SyncSettingsSectionComponent,
    settings: SYNC_SETTINGS,
  }),
  settingsSection({
    id: "clipboard",
    headingKey: "clipboardHeader",
    component: ClipboardSettingsSectionComponent,
    settings: CLIPBOARD_SETTINGS,
  }),
];
