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
