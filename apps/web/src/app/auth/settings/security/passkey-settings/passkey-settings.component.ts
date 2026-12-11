import { Component } from "@angular/core";

import { WebauthnLoginSettingsModule } from "../../webauthn-login-settings";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-passkey-settings",
  templateUrl: "passkey-settings.component.html",
  imports: [WebauthnLoginSettingsModule],
})
export class PasskeySettingsComponent {}
