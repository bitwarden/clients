import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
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
  LinkModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { OrganizationUserView } from "../../../core/views/organization-user.view";
import { AvatarIdPipe } from "../../pipes/avatar-id.pipe";

/** One row of the dialog: a member and the fingerprint phrase of the key they'll be confirmed with. */
export type BulkConfirmFingerprintRow = {
  member: OrganizationUserView;
  fingerprint: string;
};

export type BulkConfirmFingerprintDialogData = {
  rows: BulkConfirmFingerprintRow[];
};

/**
 * Lists each member's fingerprint phrase for the admin to verify before a bulk confirm. Display
 * only: the keys and phrases are worked out before it opens, and the confirm runs after it closes.
 * Closes with `true` on Confirm members and `false` on Cancel.
 */
@Component({
  selector: "member-bulk-confirm-fingerprint-dialog",
  templateUrl: "bulk-confirm-fingerprint-dialog.component.html",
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
    LinkModule,
    TypographyModule,
    UserNamePipe,
  ],
})
export class BulkConfirmFingerprintDialogComponent {
  private readonly data = inject<BulkConfirmFingerprintDialogData>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
  private readonly i18nService = inject(I18nService);

  protected readonly rows = this.data.rows;

  protected readonly table = defineTable<BulkConfirmFingerprintRow>(signal(this.rows));

  protected readonly title =
    this.rows.length === 1
      ? this.i18nService.t("confirmMemberTitle")
      : this.i18nService.t("confirmMembersTitle", this.rows.length.toString());

  protected async confirm(): Promise<void> {
    await this.dialogRef.close(true);
  }

  protected async cancel(): Promise<void> {
    await this.dialogRef.close(false);
  }

  static open(
    dialogService: DialogService,
    config: DialogConfig<BulkConfirmFingerprintDialogData>,
  ) {
    return dialogService.open<boolean, BulkConfirmFingerprintDialogData>(
      BulkConfirmFingerprintDialogComponent,
      config,
    );
  }
}
