import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  AvatarModule,
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitTableV2Component,
  type BitwardenIcon,
  ButtonModule,
  CalloutModule,
  defineTable,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogRef,
  DialogService,
  IconModule,
  TypographyModule,
} from "@bitwarden/components";
import { OrganizationUserStatusType } from "@bitwarden/sdk-internal";
import { I18nPipe } from "@bitwarden/ui-common";

import { OrganizationUserView } from "../../../core/views/organization-user.view";
import { AvatarIdPipe } from "../../pipes/avatar-id.pipe";

export const MemberConfirmAction = Object.freeze({
  Revoke: "revoke",
  Remove: "remove",
  Delete: "delete",
} as const);
export type MemberConfirmAction = (typeof MemberConfirmAction)[keyof typeof MemberConfirmAction];

export type MemberActionConfirmParams = {
  action: MemberConfirmAction;
  /** The members the action will be sent for, never including the admin themselves. */
  members: OrganizationUserView[];
  /** Whether the admin selected their own account, which the action leaves out. */
  selfExcluded: boolean;
  organizationName: string;
  /**
   * Opened from one member's row menu: uses the single-member copy, and shows the
   * no-master-password warning inline rather than listing the member in a table.
   */
  single?: boolean;
};

/**
 * Asks the admin to confirm Revoke, Remove or Delete. Shows the simple dialog unless some members
 * would be locked out for lack of a master password, in which case it lists them in a large
 * dialog. From a row menu ({@link MemberActionConfirmParams.single}) it shows that warning inline
 * in a default-size dialog instead. Closes with `true` when the admin confirms.
 */
@Component({
  selector: "app-member-action-confirm-dialog",
  templateUrl: "member-action-confirm-dialog.component.html",
  imports: [
    AvatarIdPipe,
    AvatarModule,
    BitCellComponent,
    BitCellDefDirective,
    BitColumnComponent,
    BitHeaderCellComponent,
    BitTableV2Component,
    ButtonModule,
    CalloutModule,
    DialogModule,
    I18nPipe,
    IconModule,
    TypographyModule,
    UserNamePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberActionConfirmDialogComponent {
  protected readonly params = inject<MemberActionConfirmParams>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
  private readonly i18nService = inject(I18nService);

  /**
   * Needs confirmation and Active members without a master password, who'd be locked out. Delete
   * has no such warning.
   */
  protected readonly withoutMasterPassword = computed<OrganizationUserView[]>(() =>
    this.params.action === MemberConfirmAction.Delete
      ? []
      : this.params.members.filter(
          (member) =>
            [OrganizationUserStatusType.Accepted, OrganizationUserStatusType.Confirmed].includes(
              member.status,
            ) && member.hasMasterPassword === false,
        ),
  );

  protected readonly table = defineTable<OrganizationUserView, "member" | "details">(
    this.withoutMasterPassword,
  );

  /**
   * Simple layout unless there's a warning: a single member's goes inline in a default-size
   * dialog, while bulk lists the members in a table in the full one.
   */
  protected readonly layout = computed<"simple" | "default" | "full">(() => {
    if (this.withoutMasterPassword().length === 0) {
      return "simple";
    }
    return this.params.single ? "default" : "full";
  });

  protected readonly title = computed<string>(() => {
    const count = this.params.members.length;
    switch (this.params.action) {
      case MemberConfirmAction.Revoke:
        if (this.params.single) {
          return this.i18nService.t("revokeThisMembersAccessTitle");
        }
        return count === 1
          ? this.i18nService.t("revokeAccessForMemberTitle")
          : this.i18nService.t("revokeAccessForMembersTitle", count);
      case MemberConfirmAction.Remove:
        if (this.params.single) {
          return this.i18nService.t("removeMember");
        }
        return count === 1
          ? this.i18nService.t("removeMemberCountTitle")
          : this.i18nService.t("removeMembersCountTitle", count);
      case MemberConfirmAction.Delete:
        if (this.params.single) {
          return this.i18nService.t("deleteMemberAccountTitle");
        }
        return count === 1
          ? this.i18nService.t("deleteMemberAccountCountTitle")
          : this.i18nService.t("deleteMemberAccountsCountTitle", count);
    }
  });

  protected readonly body = computed<string>(() => {
    const count = this.params.members.length;
    const organizationName = this.params.organizationName;
    switch (this.params.action) {
      case MemberConfirmAction.Revoke:
        return count === 1
          ? this.i18nService.t("revokeMemberConfirmBody", organizationName)
          : this.i18nService.t("revokeMembersConfirmBody", organizationName);
      case MemberConfirmAction.Remove:
        // Removing a Key Connector member permanently deactivates their account.
        if (this.params.single && this.params.members[0]?.usesKeyConnector) {
          return this.i18nService.t("removeUserConfirmationKeyConnector");
        }
        return count === 1
          ? this.i18nService.t("removeMemberConfirmBody", organizationName)
          : this.i18nService.t("removeMembersConfirmBody", organizationName);
      case MemberConfirmAction.Delete:
        return count === 1
          ? this.i18nService.t("deleteMemberAccountConfirmBody")
          : this.i18nService.t("deleteMemberAccountsConfirmBody", count);
    }
  });

  /** The lock-out warning, or `undefined` when no member would be locked out. */
  protected readonly noMasterPasswordWarning = computed<string | undefined>(() => {
    const count = this.withoutMasterPassword().length;
    if (count === 0) {
      return undefined;
    }
    switch (this.params.action) {
      case MemberConfirmAction.Revoke:
        if (this.params.single) {
          return this.i18nService.t("revokeThisMemberNoMasterPasswordWarning");
        }
        return count === 1
          ? this.i18nService.t("revokeMemberNoMasterPasswordWarning")
          : this.i18nService.t("revokeMembersNoMasterPasswordWarning", count);
      case MemberConfirmAction.Remove:
        if (this.params.single) {
          return this.i18nService.t("removeThisMemberNoMasterPasswordWarning");
        }
        return count === 1
          ? this.i18nService.t("removeMemberNoMasterPasswordWarning")
          : this.i18nService.t("removeMembersNoMasterPasswordWarning", count);
      case MemberConfirmAction.Delete:
        return undefined;
    }
  });

  protected readonly selfExcludedMessage = computed<string>(() => {
    switch (this.params.action) {
      case MemberConfirmAction.Revoke:
        return this.i18nService.t("excludedCantRevokeSelf");
      case MemberConfirmAction.Remove:
        return this.i18nService.t("excludedCantRemoveSelf");
      case MemberConfirmAction.Delete:
        return this.i18nService.t("excludedCantDeleteSelf");
    }
  });

  protected readonly buttonLabel = computed<string>(() => {
    switch (this.params.action) {
      case MemberConfirmAction.Revoke:
        return this.i18nService.t("revoke");
      case MemberConfirmAction.Remove:
        return this.i18nService.t("remove");
      case MemberConfirmAction.Delete:
        return this.i18nService.t("delete");
    }
  });

  protected readonly icon = computed<{ name: BitwardenIcon; className: string }>(() =>
    this.params.action === MemberConfirmAction.Revoke
      ? { name: "bwi-warning", className: "tw-text-warning" }
      : { name: "bwi-error", className: "tw-text-danger" },
  );

  protected confirm(): void {
    void this.dialogRef.close(true);
  }

  protected cancel(): void {
    void this.dialogRef.close(false);
  }

  static open(dialogService: DialogService, config: DialogConfig<MemberActionConfirmParams>) {
    return dialogService.open<boolean, MemberActionConfirmParams>(
      MemberActionConfirmDialogComponent,
      config,
    );
  }
}
