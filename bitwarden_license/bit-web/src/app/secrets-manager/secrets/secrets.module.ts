import { NgModule } from "@angular/core";

import { SecretsManagerSharedModule } from "../shared/sm-shared.module";

import { SecretDeleteDialogComponent } from "./dialog/secret-delete.component";
import { SecretDialogComponent } from "./dialog/secret-dialog.component";
import { SecretExpirationComponent } from "./dialog/secret-expiration.component";
import { SecretViewDialogComponent } from "./dialog/secret-view-dialog.component";
import { SecretsRoutingModule } from "./secrets-routing.module";
import { SecretsComponent } from "./secrets.component";

@NgModule({
  imports: [SecretsManagerSharedModule, SecretsRoutingModule, SecretExpirationComponent],
  declarations: [
    SecretDeleteDialogComponent,
    SecretDialogComponent,
    SecretViewDialogComponent,
    SecretsComponent,
  ],
  providers: [],
})
export class SecretsModule {}
