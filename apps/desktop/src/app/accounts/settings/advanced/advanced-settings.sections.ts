import { SettingsSection } from "../definitions/setting-definition";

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
  },
  {
    id: "performance",
    headingKey: "performanceHeader",
    component: PerformanceSettingsSectionComponent,
    settings: Object.values(PERFORMANCE_SETTINGS),
  },
];
