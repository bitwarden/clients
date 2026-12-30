import { inject, signal } from "@angular/core";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SettingsSection, settingsSection } from "../definitions/setting-definition";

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
  settingsSection({
    id: "privacy",
    headingKey: "privacyHeader",
    component: PrivacySettingsSectionComponent,
    settings: PRIVACY_SETTINGS,
    setup: () => ({
      allowScreenshots: {
        visible: signal(showAllowScreenshots(inject(PlatformUtilsService).getDevice())),
      },
    }),
  }),
  settingsSection({
    id: "performance",
    headingKey: "performanceHeader",
    component: PerformanceSettingsSectionComponent,
    settings: PERFORMANCE_SETTINGS,
  }),
];
