import { inject, signal } from "@angular/core";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SettingsSection } from "../definitions/setting-definition";

import { AppearanceSettingsSectionComponent } from "./appearance-settings-section.component";
import { runInBackgroundDescriptionKey, showOpenAtLogin } from "./startup-settings";
import { StartupSettingsSectionComponent } from "./startup-settings-section.component";
import { VaultDisplaySettingsSectionComponent } from "./vault-display-settings-section.component";

export const GENERAL_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "appearance",
    headingKey: "appearanceHeader",
    component: AppearanceSettingsSectionComponent,
    settings: [
      {
        id: "theme",
        labelKey: "theme",
        descriptionKey: "themeDescVfo1",
        keywords: ["settingsSearchKeywordsThemeVfo1"],
      },
      { id: "language", labelKey: "language", descriptionKey: "languageDescVfo1" },
    ],
  },
  {
    id: "vaultDisplay",
    headingKey: "vaultDisplayHeader",
    component: VaultDisplaySettingsSectionComponent,
    settings: [
      {
        id: "showFavicons",
        labelKey: "showIconsChangePasswordUrls",
        descriptionKey: "showIconsChangePasswordUrlsDesc",
      },
      {
        id: "showQuickCopyActions",
        labelKey: "showQuickCopyActionsInVault",
        descriptionKey: "showQuickCopyActionsInVaultDesc",
      },
    ],
  },
  {
    id: "startup",
    headingKey: "startupHeader",
    component: StartupSettingsSectionComponent,
    settings: [
      {
        id: "runInBackground",
        labelKey: "runInBackground",
        descriptionKey: "runInBackgroundDescVfo1",
      },
      { id: "openAtLogin", labelKey: "openAtLogin", descriptionKey: "openAtLoginDesc" },
    ],
    setup: () => ({
      runInBackground: {
        copy: signal({
          descriptionKey: runInBackgroundDescriptionKey(inject(PlatformUtilsService).getDevice()),
        }),
      },
      openAtLogin: { visible: signal(showOpenAtLogin()) },
    }),
  },
];
