import { ChangeDetectionStrategy, Component } from "@angular/core";

import { SessionTimeoutSettingsComponent } from "@bitwarden/key-management-ui";

import { SettingDeclaration, settingElementId } from "../definitions/setting-definition";

export const SESSION_TIMEOUT_SETTINGS = {
  sessionTimeout: {
    id: "sessionTimeout",
    labelKey: "sessionTimeoutHeader",
    keywords: [
      "vaultTimeout",
      "vaultTimeout1",
      "sessionTimeoutSettingsAction",
      "settingsSearchKeywordsTimeout",
    ],
  },
} satisfies Record<string, SettingDeclaration>;

/**
 * The Session timeout card. The available timeout actions follow the stored unlock methods, so it
 * updates by itself when the Unlock methods section turns PIN or biometrics on or off.
 */
@Component({
  selector: "app-session-timeout-settings-section",
  template: `
    <div
      [id]="elementId"
      class="tw-rounded-xl tw-border tw-border-solid tw-border-border-base tw-p-4"
    >
      <bit-session-timeout-settings />
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SessionTimeoutSettingsComponent],
})
export class SessionTimeoutSettingsSectionComponent {
  protected readonly elementId = settingElementId(SESSION_TIMEOUT_SETTINGS.sessionTimeout.id);
}
