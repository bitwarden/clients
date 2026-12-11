import { inject, signal } from "@angular/core";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SettingsSection } from "../definitions/setting-definition";

import { showAllowScreenshots } from "./advanced-settings";
import { PerformanceSettingsSectionComponent } from "./performance-settings-section.component";
import { PrivacySettingsSectionComponent } from "./privacy-settings-section.component";

export const ADVANCED_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "privacy",
    headingKey: "privacyHeader",
    component: PrivacySettingsSectionComponent,
    settings: [
      {
        id: "allowScreenshots",
        labelKey: "allowScreenshots",
        descriptionKey: "allowScreenshotsDescVfo1",
        keywords: ["settingsSearchKeywordsScreenshotsVfo1"],
      },
    ],
    setup: () => ({
      allowScreenshots: {
        visible: signal(showAllowScreenshots(inject(PlatformUtilsService).getDevice())),
      },
    }),
  },
  {
    id: "performance",
    headingKey: "performanceHeader",
    component: PerformanceSettingsSectionComponent,
    settings: [
      {
        id: "hardwareAcceleration",
        labelKey: "enableHardwareAcceleration",
        descriptionKey: "enableHardwareAccelerationDescVfo1",
        keywords: ["settingsSearchKeywordsHardwareAccelerationVfo1"],
      },
    ],
  },
];
