import { CommonModule } from "@angular/common";
import { NgModule } from "@angular/core";

import { PopoverModule } from "@bitwarden/components";
import { ChangeKdfConfirmationComponent } from "@bitwarden/key-management-ui";

import { SharedModule } from "../../shared";

import { ChangeKdfComponent } from "./change-kdf.component";

@NgModule({
  imports: [CommonModule, SharedModule, PopoverModule, ChangeKdfConfirmationComponent],
  declarations: [ChangeKdfComponent],
  exports: [ChangeKdfComponent, ChangeKdfConfirmationComponent],
})
export class ChangeKdfModule {}
