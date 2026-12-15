import { SettingsSection } from "../definitions/setting-definition";

import {
  APPEARANCE_SETTINGS,
  AppearanceSettingsSectionComponent,
} from "./appearance-settings-section.component";
import {
  STARTUP_SETTINGS,
  StartupSettingsSectionComponent,
} from "./startup-settings-section.component";
import {
  VAULT_DISPLAY_SETTINGS,
  VaultDisplaySettingsSectionComponent,
} from "./vault-display-settings-section.component";

export const GENERAL_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "appearance",
    headingKey: "appearanceHeader",
    component: AppearanceSettingsSectionComponent,
    settings: Object.values(APPEARANCE_SETTINGS),
  },
  {
    id: "vaultDisplay",
    headingKey: "vaultDisplayHeader",
    component: VaultDisplaySettingsSectionComponent,
    settings: Object.values(VAULT_DISPLAY_SETTINGS),
  },
  {
    id: "startup",
    headingKey: "startupHeader",
    component: StartupSettingsSectionComponent,
    settings: Object.values(STARTUP_SETTINGS),
  },
];
