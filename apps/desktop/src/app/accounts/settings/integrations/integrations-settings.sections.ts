import { computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { from, of } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopAutofillService } from "../../../../autofill/services/desktop-autofill.service";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingsSection } from "../definitions/setting-definition";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";

import {
  AGENT_ACCESS_SETTINGS,
  AgentAccessSettingsSectionComponent,
} from "./agent-access-settings-section.component";
import {
  AGENT_CAPABILITIES_SETTINGS,
  AgentCapabilitiesSettingsSectionComponent,
} from "./agent-capabilities-settings-section.component";
import { AUTOTYPE_SETTINGS, AutotypeSectionComponent } from "./autotype-section.component";
import {
  BROWSER_SETTINGS,
  BrowserIntegrationSettingsSectionComponent,
} from "./browser-integration-settings-section.component";
import { autotypeVisibility$, showDuckDuckGoIntegration } from "./integration-settings";
import {
  PASSKEY_SETTINGS,
  PasskeyProviderSectionComponent,
} from "./passkey-provider-section.component";
import {
  SSH_AGENT_SETTINGS,
  SshAgentSettingsSectionComponent,
} from "./ssh-agent-settings-section.component";

/** Agent access is not available in the Mac App Store build, which does not ship the agent tool. */
function agentAccessAvailable(): boolean {
  return !inject(PlatformUtilsService).isMacAppStore();
}

/** Whether agent access is on, which the settings that depend on it follow. */
function agentAccessEnabled() {
  return toSignal(
    inject(DesktopSettingsService).agentAccessEnabled$.pipe(catchError(() => of(false))),
    { initialValue: false },
  );
}

export const INTEGRATIONS_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "sshAgent",
    headingKey: "sshAgentHeader",
    component: SshAgentSettingsSectionComponent,
    settings: Object.values(SSH_AGENT_SETTINGS),
    setup: () => ({
      [SSH_AGENT_SETTINGS.sshAgentPromptBehavior.id]: {
        visible: toSignal(inject(DesktopSettingsService).sshAgentEnabled$, { initialValue: false }),
      },
    }),
  },
  {
    id: "agentAccess",
    headingKey: "agentAccessHeader",
    component: AgentAccessSettingsSectionComponent,
    settings: Object.values(AGENT_ACCESS_SETTINGS),
    setup: () => {
      const available = agentAccessAvailable();
      const enabled = agentAccessEnabled();
      const whileEnabled = computed(() => available && enabled());
      return {
        [AGENT_ACCESS_SETTINGS.enableAgentAccess.id]: { visible: signal(available) },
        [AGENT_ACCESS_SETTINGS.connectAgent.id]: { visible: whileEnabled },
        [AGENT_ACCESS_SETTINGS.promptBehavior.id]: { visible: whileEnabled },
      };
    },
  },
  {
    id: "agentCapabilities",
    headingKey: "agentAccessCapabilitiesHeader",
    component: AgentCapabilitiesSettingsSectionComponent,
    settings: Object.values(AGENT_CAPABILITIES_SETTINGS),
    setup: () => {
      const available = agentAccessAvailable();
      const enabled = agentAccessEnabled();
      const whileEnabled = computed(() => available && enabled());
      return Object.fromEntries(
        Object.values(AGENT_CAPABILITIES_SETTINGS).map((setting) => [
          setting.id,
          { visible: whileEnabled },
        ]),
      );
    },
  },
  {
    id: "browsers",
    headingKey: "browsersHeader",
    component: BrowserIntegrationSettingsSectionComponent,
    settings: Object.values(BROWSER_SETTINGS),
    setup: () => ({
      [BROWSER_SETTINGS.duckDuckGoBrowserIntegration.id]: {
        visible: signal(showDuckDuckGoIntegration(inject(PlatformUtilsService).getDevice())),
      },
    }),
  },
  {
    id: "passkeys",
    headingKey: "passkeysHeader",
    component: PasskeyProviderSectionComponent,
    settings: Object.values(PASSKEY_SETTINGS),
    setup: () => {
      const desktopAutofillService = inject(DesktopAutofillService);
      return {
        [PASSKEY_SETTINGS.passkeyProvider.id]: {
          // Registration has no observable, so it is re-read whenever the user starts a search.
          visible: toSignal(
            inject(SettingsSearchRefresh).refreshes$.pipe(
              switchMap(() =>
                from(desktopAutofillService.getPasskeyProviderState()).pipe(
                  map((state) => state.registered),
                  catchError(() => of(false)),
                ),
              ),
            ),
            { initialValue: false },
          ),
        },
      };
    },
  },
  {
    id: "autotype",
    headingKey: "autotypeHeader",
    component: AutotypeSectionComponent,
    settings: Object.values(AUTOTYPE_SETTINGS),
    setup: () => {
      const visibility = toSignal(
        autotypeVisibility$(inject(ConfigService), inject(PlatformUtilsService).getDevice()),
        { initialValue: { mvp: false, ga: false } },
      );
      return {
        [AUTOTYPE_SETTINGS.autotype.id]: { visible: computed(() => visibility().mvp) },
        [AUTOTYPE_SETTINGS.autotypeGa.id]: { visible: computed(() => visibility().ga) },
      };
    },
  },
];
