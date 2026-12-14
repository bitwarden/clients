import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { OrganizationUserStatusType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import {
  AsyncActionsModule,
  AvatarModule,
  ButtonModule,
  CalloutModule,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogService,
  LinkModule,
  TableModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { AvatarIdPipe } from "../../pipes/avatar-id.pipe";
import { MemberActionsService } from "../../services/member-actions/member-actions.service";
import { ConfirmKeys } from "../../services/member-actions/member-actions.types";

import { BaseBulkConfirmComponent, BulkConfirmRow } from "./base-bulk-confirm.component";
import { BulkUserDetails } from "./bulk-status.component";

type BulkConfirmDialogParams = {
  organization: Organization;
  users: BulkUserDetails[];
};

@Component({
  templateUrl: "bulk-confirm-dialog.component.html",
  selector: "member-bulk-comfirm-dialog",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    AvatarIdPipe,
    AvatarModule,
    ButtonModule,
    CalloutModule,
    DialogModule,
    I18nPipe,
    LinkModule,
    TableModule,
    UserNamePipe,
  ],
})
export class BulkConfirmDialogComponent extends BaseBulkConfirmComponent {
  private readonly dialogParams = inject<BulkConfirmDialogParams>(DIALOG_DATA);
  private readonly memberActionsService = inject(MemberActionsService);

  protected readonly organization: Organization = this.dialogParams.organization;

  /** The SDK-made fingerprints shown to the admin, passed back to the SDK on confirm. */
  private readonly confirmKeys = signal<ConfirmKeys>({ withKey: [], withoutKey: [] });

  constructor() {
    super();
    this.users.set(this.dialogParams.users);
  }

  protected readonly getFingerprints = async (): Promise<Map<string, string>> => {
    const confirmKeys = await firstValueFrom(
      this.memberActionsService.getConfirmKeys(this.organization, this.filteredUsers()),
    );
    this.confirmKeys.set(confirmKeys);
    return new Map(confirmKeys.withKey.map((entry) => [entry.id, entry.fingerprint]));
  };

  protected readonly isAccepted = (user: BulkUserDetails) =>
    user.status === OrganizationUserStatusType.Accepted;

  /** Members without a fingerprint are not sent and are reported with why. */
  protected readonly confirmUsers = async (): Promise<BulkConfirmRow[]> => {
    const result = await firstValueFrom(
      this.memberActionsService.bulkConfirm(this.organization, this.confirmKeys().withKey),
    );
    return [...result.successful, ...result.failed, ...this.confirmKeys().withoutKey];
  };

  static open(dialogService: DialogService, config: DialogConfig<BulkConfirmDialogParams>) {
    return dialogService.open(BulkConfirmDialogComponent, config);
  }
}
