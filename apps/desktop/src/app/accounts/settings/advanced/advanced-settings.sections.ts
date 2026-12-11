import { inject, signal } from "@angular/core";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SettingsSection } from "../definitions/setting-definition";

import { showAllowScreenshots } from "./advanced-settings";
import {
  PERFORMANCE_SETTINGS,
  PerformanceSettingsSectionComponent,
} from "./performance-settings-section.component";
import {
  PRIVACY_SETTINGS,
  PrivacySettingsSectionComponent,
} from "./privacy-settings-section.component";

export const ADVANCED_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "privacy",
    headingKey: "privacyHeader",
    component: PrivacySettingsSectionComponent,
    settings: Object.values(PRIVACY_SETTINGS),
    setup: () => ({
      [PRIVACY_SETTINGS.allowScreenshots.id]: {
        visible: signal(showAllowScreenshots(inject(PlatformUtilsService).getDevice())),
      },
    }),
  },
  {
    id: "performance",
    headingKey: "performanceHeader",
    component: PerformanceSettingsSectionComponent,
    settings: Object.values(PERFORMANCE_SETTINGS),
  },
];
