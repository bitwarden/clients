import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { UserTypePipe } from "@bitwarden/angular/pipes/user-type.pipe";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  AvatarModule,
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitTableV2Component,
  ButtonModule,
  defineTable,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogRef,
  DialogService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { OrganizationUserView } from "../../../core/views/organization-user.view";
import { AvatarIdPipe } from "../../pipes/avatar-id.pipe";

/** A product members can be added to from the bulk actions bar. */
export type BulkAddProduct = "secretsManager" | "privilegedControls";

export type BulkAddToProductParams = {
  product: BulkAddProduct;
  members: OrganizationUserView[];
};

/**
 * Lists the members about to be added to a product, with their role, for the admin to approve.
 * Display only: the request runs after it closes. Closes with `true` on Add members and `false`
 * on Cancel.
 */
@Component({
  selector: "member-bulk-add-to-product-dialog",
  templateUrl: "bulk-add-to-product-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AvatarIdPipe,
    AvatarModule,
    BitCellComponent,
    BitCellDefDirective,
    BitColumnComponent,
    BitHeaderCellComponent,
    BitTableV2Component,
    ButtonModule,
    DialogModule,
    I18nPipe,
    TypographyModule,
    UserNamePipe,
    UserTypePipe,
  ],
})
export class BulkAddToProductDialogComponent {
  private readonly data = inject<BulkAddToProductParams>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
  private readonly i18nService = inject(I18nService);

  protected readonly members = this.data.members;

  protected readonly table = defineTable<OrganizationUserView, "member" | "role">(
    signal(this.members),
  );

  private readonly productName = this.i18nService.t(this.data.product);

  protected readonly title =
    this.members.length === 1
      ? this.i18nService.t("addMemberToProductTitle", this.productName)
      : this.i18nService.t(
          "addMembersToProductTitle",
          this.members.length.toString(),
          this.productName,
        );

  protected readonly description =
    this.members.length === 1
      ? this.i18nService.t("addMemberToProductDesc", this.productName)
      : this.i18nService.t(
          "addMembersToProductDesc",
          this.members.length.toString(),
          this.productName,
        );

  protected async add(): Promise<void> {
    await this.dialogRef.close(true);
  }

  protected async cancel(): Promise<void> {
    await this.dialogRef.close(false);
  }

  static open(dialogService: DialogService, config: DialogConfig<BulkAddToProductParams>) {
    return dialogService.open<boolean, BulkAddToProductParams>(
      BulkAddToProductDialogComponent,
      config,
    );
  }
}
