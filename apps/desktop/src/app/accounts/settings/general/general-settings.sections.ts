import { inject, signal } from "@angular/core";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SettingsSection, settingsSection } from "../definitions/setting-definition";

import {
  APPEARANCE_SETTINGS,
  AppearanceSettingsSectionComponent,
} from "./appearance-settings-section.component";
import {
  AUTO_BACKUP_SETTINGS,
  AutoBackupSettingsSectionComponent,
} from "./auto-backup-settings-section.component";
import { runInBackgroundDescriptionKey, showOpenAtLogin } from "./startup-settings";
import {
  STARTUP_SETTINGS,
  StartupSettingsSectionComponent,
} from "./startup-settings-section.component";
import {
  VAULT_DISPLAY_SETTINGS,
  VaultDisplaySettingsSectionComponent,
} from "./vault-display-settings-section.component";

export const GENERAL_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  settingsSection({
    id: "appearance",
    headingKey: "appearanceHeader",
    component: AppearanceSettingsSectionComponent,
    settings: APPEARANCE_SETTINGS,
  }),
  settingsSection({
    id: "vaultDisplay",
    headingKey: "vaultDisplayHeader",
    component: VaultDisplaySettingsSectionComponent,
    settings: VAULT_DISPLAY_SETTINGS,
  }),
  settingsSection({
    id: "startup",
    headingKey: "startupHeader",
    component: StartupSettingsSectionComponent,
    settings: STARTUP_SETTINGS,
    setup: () => ({
      runInBackground: {
        descriptionKey: signal(
          runInBackgroundDescriptionKey(inject(PlatformUtilsService).getDevice()),
        ),
      },
      openAtLogin: { visible: signal(showOpenAtLogin()) },
    }),
  }),
  settingsSection({
    id: "autoBackup",
    headingKey: "exportVault",
    component: AutoBackupSettingsSectionComponent,
    settings: AUTO_BACKUP_SETTINGS,
  }),
];
