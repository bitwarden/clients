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

import { AutotypeSectionComponent } from "./autotype-section.component";
import { BrowserIntegrationSettingsSectionComponent } from "./browser-integration-settings-section.component";
import { autotypeVisibility$, showDuckDuckGoIntegration } from "./integration-settings";
import { PasskeyProviderSectionComponent } from "./passkey-provider-section.component";
import { SshAgentSettingsSectionComponent } from "./ssh-agent-settings-section.component";

export const INTEGRATIONS_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: "sshAgent",
    headingKey: "sshAgentHeader",
    component: SshAgentSettingsSectionComponent,
    settings: [
      { id: "enableSshAgent", labelKey: "enableSshAgent", descriptionKey: "enableSshAgentDesc" },
      {
        id: "sshAgentPromptBehavior",
        labelKey: "sshAgentPromptBehaviorVfo1",
        descriptionKey: "sshAgentPromptBehaviorDesc",
      },
    ],
    setup: () => ({
      sshAgentPromptBehavior: {
        visible: toSignal(inject(DesktopSettingsService).sshAgentEnabled$, { initialValue: false }),
      },
    }),
  },
  {
    id: "browsers",
    headingKey: "browsersHeader",
    component: BrowserIntegrationSettingsSectionComponent,
    settings: [
      {
        id: "duckDuckGoBrowserIntegration",
        labelKey: "enableDuckDuckGoBrowserIntegration",
        descriptionKey: "enableDuckDuckGoBrowserIntegrationDesc",
      },
    ],
    setup: () => ({
      duckDuckGoBrowserIntegration: {
        visible: signal(showDuckDuckGoIntegration(inject(PlatformUtilsService).getDevice())),
      },
    }),
  },
  {
    id: "passkeys",
    headingKey: "passkeysHeader",
    component: PasskeyProviderSectionComponent,
    settings: [
      {
        id: "passkeyProvider",
        labelKey: "passkeyProvider",
        descriptionKey: "passkeyProviderDesc",
        keywords: ["manageInSystemSettings"],
      },
    ],
    setup: () => {
      const desktopAutofillService = inject(DesktopAutofillService);
      return {
        passkeyProvider: {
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
    settings: [
      {
        id: "autotype",
        labelKey: "enableAutotypeShortcutPreviewVfo1",
        descriptionKey: "enableAutotypeShortcutDescription",
        keywords: ["settingsSearchKeywordsAutotypeVfo1"],
      },
      {
        id: "autotypeGa",
        labelKey: "enableAutotypeGaShortcut",
        descriptionKey: "enableAutotypeShortcutDescription",
        keywords: ["settingsSearchKeywordsAutotypeVfo1"],
      },
    ],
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
  },
];
