import { SettingsSection } from "../definitions/setting-definition";

import { AUTOTYPE_SETTINGS, AutotypeSectionComponent } from "./autotype-section.component";
import {
  BROWSER_SETTINGS,
  BrowserIntegrationSettingsSectionComponent,
} from "./browser-integration-settings-section.component";
import {
  PASSKEY_SETTINGS,
  PasskeyProviderSectionComponent,
} from "./passkey-provider-section.component";
import {
  SSH_AGENT_SETTINGS,
  SshAgentSettingsSectionComponent,
} from "./ssh-agent-settings-section.component";

export const INTEGRATIONS_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "sshAgent",
    headingKey: "sshAgentHeader",
    component: SshAgentSettingsSectionComponent,
    settings: Object.values(SSH_AGENT_SETTINGS),
  },
  {
    id: "browsers",
    headingKey: "browsersHeader",
    component: BrowserIntegrationSettingsSectionComponent,
    settings: Object.values(BROWSER_SETTINGS),
  },
  {
    id: "passkeys",
    headingKey: "passkeysHeader",
    component: PasskeyProviderSectionComponent,
    settings: Object.values(PASSKEY_SETTINGS),
  },
  {
    id: "autotype",
    headingKey: "autotypeHeader",
    component: AutotypeSectionComponent,
    settings: Object.values(AUTOTYPE_SETTINGS),
  },
];
