import { ChangeDetectionStrategy, Component } from "@angular/core";

import { SegmentedCardComponent } from "@bitwarden/components";
import { SessionTimeoutSettingsComponent } from "@bitwarden/key-management-ui";

/**
 * The Session timeout card. The available timeout actions follow the stored unlock methods, so it
 * updates by itself when the Unlock methods section turns PIN or biometrics on or off.
 */
@Component({
  selector: "app-session-timeout-settings-section",
  template: `
    <bit-card-segmented>
      <div id="settings-row-sessionTimeout" class="tw-p-4">
        <bit-session-timeout-settings />
      </div>
    </bit-card-segmented>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SegmentedCardComponent, SessionTimeoutSettingsComponent],
})
export class SessionTimeoutSettingsSectionComponent {}
