import { SettingsSection } from "../definitions/setting-definition";

import { ClipboardSettingsSectionComponent } from "./clipboard-settings-section.component";
import { SyncSettingsSectionComponent } from "./sync-settings-section.component";

export const VAULT_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "sync",
    headingKey: "syncHeader",
    component: SyncSettingsSectionComponent,
    settings: [
      { id: "syncVault", labelKey: "syncVaultHeading", keywords: ["syncNow", "lastSyncLabel"] },
    ],
  },
  {
    id: "clipboard",
    headingKey: "clipboardHeader",
    component: ClipboardSettingsSectionComponent,
    settings: [
      { id: "clearClipboard", labelKey: "clearClipboard", descriptionKey: "clearClipboardDesc" },
      {
        id: "minimizeOnCopyToClipboard",
        labelKey: "minimizeOnCopyToClipboard",
        descriptionKey: "minimizeOnCopyToClipboardDescVfo1",
      },
    ],
  },
];
