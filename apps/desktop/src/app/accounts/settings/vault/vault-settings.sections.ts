import { SettingsSection } from "../definitions/setting-definition";

import {
  CLIPBOARD_SETTINGS,
  ClipboardSettingsSectionComponent,
} from "./clipboard-settings-section.component";
import { SYNC_SETTINGS, SyncSettingsSectionComponent } from "./sync-settings-section.component";

export const VAULT_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "sync",
    headingKey: "syncHeader",
    component: SyncSettingsSectionComponent,
    settings: Object.values(SYNC_SETTINGS),
  },
  {
    id: "clipboard",
    headingKey: "clipboardHeader",
    component: ClipboardSettingsSectionComponent,
    settings: Object.values(CLIPBOARD_SETTINGS),
  },
];
