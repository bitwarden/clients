import { ChangeDetectionStrategy, Component } from "@angular/core";

import { SecurityKeysSettingsComponent } from "@bitwarden/key-management-ui";
import { I18nPipe } from "@bitwarden/ui-common";

import { PopOutComponent } from "../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../platform/popup/layout/popup-page.component";

/**
 * The popup page for the account's master password security, key rotation and keys.
 */
@Component({
  templateUrl: "keys-page.component.html",
  imports: [
    I18nPipe,
    PopupPageComponent,
    PopupHeaderComponent,
    PopOutComponent,
    SecurityKeysSettingsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KeysPageComponent {}
