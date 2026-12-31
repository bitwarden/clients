import { NgModule } from "@angular/core";

import {
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitHeaderRowComponent,
  BitRowComponent,
  BitTableV2Component,
  BulkActionComponent,
  BulkActionsBarComponent,
  CardComponent,
  MultiSelectModule,
  SearchModule,
  SelectModule,
  StatusLockupComponent,
  FormFieldModule,
  IconModule,
} from "@bitwarden/components";
import { CoreOrganizationModule } from "@bitwarden/web-vault/app/admin-console/organizations/core";
import { DynamicAvatarComponent } from "@bitwarden/web-vault/app/components/dynamic-avatar.component";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";
import { ProductSwitcherModule } from "@bitwarden/web-vault/app/layouts/product-switcher/product-switcher.module";
import { SharedModule } from "@bitwarden/web-vault/app/shared";

import { AccessPolicySelectorComponent } from "./access-policies/access-policy-selector/access-policy-selector.component";
import { BulkConfirmationDialogComponent } from "./dialogs/bulk-confirmation-dialog.component";
import { BulkStatusDialogComponent } from "./dialogs/bulk-status-dialog.component";
import { NewMenuComponent } from "./new-menu.component";
import { OrgSuspendedComponent } from "./org-suspended.component";
import { ProjectsListV2Component } from "./projects-list-v2.component";
import { ProjectsListComponent } from "./projects-list.component";
import { SecretsListV2Component } from "./secrets-list-v2.component";
import { SecretsListComponent } from "./secrets-list.component";

@NgModule({
  imports: [
    SharedModule,
    ProductSwitcherModule,
    MultiSelectModule,
    CoreOrganizationModule,
    StatusLockupComponent,
    SelectModule,
    DynamicAvatarComponent,
    SearchModule,
    HeaderModule,
    CardComponent,
    FormFieldModule,
    IconModule,
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderRowComponent,
    BitRowComponent,
    BitHeaderCellComponent,
    BitCellComponent,
    BulkActionsBarComponent,
    BulkActionComponent,
  ],
  exports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderRowComponent,
    BitRowComponent,
    BitHeaderCellComponent,
    BitCellComponent,
    BulkActionsBarComponent,
    BulkActionComponent,
    AccessPolicySelectorComponent,
    BulkConfirmationDialogComponent,
    BulkStatusDialogComponent,
    FormFieldModule,
    HeaderModule,
    NewMenuComponent,
    StatusLockupComponent,
    ProjectsListComponent,
    ProjectsListV2Component,
    SearchModule,
    SecretsListComponent,
    SecretsListV2Component,
    CardComponent,
    SelectModule,
    SharedModule,
  ],
  declarations: [
    AccessPolicySelectorComponent,
    BulkConfirmationDialogComponent,
    BulkStatusDialogComponent,
    NewMenuComponent,
    OrgSuspendedComponent,
    ProjectsListComponent,
    ProjectsListV2Component,
    SecretsListComponent,
    SecretsListV2Component,
  ],
  providers: [],
  bootstrap: [],
})
export class SecretsManagerSharedModule {}
