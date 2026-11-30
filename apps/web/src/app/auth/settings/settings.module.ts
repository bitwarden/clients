import { NgModule } from "@angular/core";

import { EmergencyAccessModule } from "@bitwarden/angular/auth/emergency-access";
import { PasswordCalloutComponent } from "@bitwarden/auth/angular";

import { SharedModule } from "../../shared";

import { WebauthnLoginSettingsModule } from "./webauthn-login-settings";

@NgModule({
  imports: [
    SharedModule,
    WebauthnLoginSettingsModule,
    EmergencyAccessModule,
    PasswordCalloutComponent,
  ],
  declarations: [],
  providers: [],
  exports: [],
})
export class AuthSettingsModule {}
