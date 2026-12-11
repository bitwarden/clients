import { ChangeDetectionStrategy, Component } from "@angular/core";

import { SegmentedCardComponent } from "@bitwarden/components";
import { SessionTimeoutSettingsComponent } from "@bitwarden/key-management-ui";

import { SettingDeclaration, settingsRowId } from "../definitions/setting-definition";

export const SESSION_TIMEOUT_SETTINGS = {
  sessionTimeout: {
    id: "sessionTimeout",
    labelKey: "sessionTimeoutHeader",
    keywords: [
      "vaultTimeout",
      "vaultTimeout1",
      "sessionTimeoutSettingsAction",
      "settingsSearchKeywordsTimeoutVfo1",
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
    <bit-card-segmented>
      <div [id]="rowId" class="tw-p-4">
        <bit-session-timeout-settings />
      </div>
    </bit-card-segmented>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SegmentedCardComponent, SessionTimeoutSettingsComponent],
})
export class SessionTimeoutSettingsSectionComponent {
  protected readonly rowId = settingsRowId(SESSION_TIMEOUT_SETTINGS.sessionTimeout.id);
}
