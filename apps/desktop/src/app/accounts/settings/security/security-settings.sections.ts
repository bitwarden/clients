import { SettingsSection } from "../definitions/setting-definition";

import {
  SESSION_TIMEOUT_SETTINGS,
  SessionTimeoutSettingsSectionComponent,
} from "./session-timeout-settings-section.component";
import {
  UNLOCK_SETTINGS,
  UnlockSettingsSectionComponent,
} from "./unlock-settings-section.component";

export const SECURITY_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "unlock",
    headingKey: "unlockMethodsHeader",
    component: UnlockSettingsSectionComponent,
    settings: Object.values(UNLOCK_SETTINGS),
  },
  {
    id: "sessionTimeout",
    headingKey: "sessionTimeoutHeader",
    component: SessionTimeoutSettingsSectionComponent,
    settings: Object.values(SESSION_TIMEOUT_SETTINGS),
  },
];
