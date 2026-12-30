import { computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { from, of } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopAutofillService } from "../../../../autofill/services/desktop-autofill.service";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingsSection, settingsSection } from "../definitions/setting-definition";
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
  settingsSection({
    id: "sshAgent",
    headingKey: "sshAgentHeader",
    component: SshAgentSettingsSectionComponent,
    settings: SSH_AGENT_SETTINGS,
    setup: () => ({
      sshAgentPromptBehavior: {
        visible: toSignal(inject(DesktopSettingsService).sshAgentEnabled$, { initialValue: false }),
      },
    }),
  }),
  settingsSection({
    id: "browsers",
    headingKey: "browsersHeader",
    component: BrowserIntegrationSettingsSectionComponent,
    settings: BROWSER_SETTINGS,
    setup: () => ({
      duckDuckGoBrowserIntegration: {
        visible: signal(showDuckDuckGoIntegration(inject(PlatformUtilsService).getDevice())),
      },
    }),
  }),
  settingsSection({
    id: "passkeys",
    headingKey: "passkeysHeader",
    component: PasskeyProviderSectionComponent,
    settings: PASSKEY_SETTINGS,
    setup: () => {
      const desktopAutofillService = inject(DesktopAutofillService);
      return {
        passkeyProvider: {
          // Registration has no observable, so it is re-read on every refresh.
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
  }),
  settingsSection({
    id: "autotype",
    headingKey: "autotypeHeader",
    component: AutotypeSectionComponent,
    settings: AUTOTYPE_SETTINGS,
    setup: () => {
      const visibility = toSignal(
        autotypeVisibility$(inject(ConfigService), inject(PlatformUtilsService).getDevice()),
        { initialValue: { mvp: false, ga: false } },
      );
      return {
        autotype: { visible: computed(() => visibility().mvp) },
        autotypeGa: { visible: computed(() => visibility().ga) },
      };
    },
  }),
];
