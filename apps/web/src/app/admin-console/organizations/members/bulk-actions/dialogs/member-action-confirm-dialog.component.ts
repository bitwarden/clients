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

export type MemberConfirmAction = "revoke" | "remove" | "delete";

export type MemberActionConfirmParams = {
  action: MemberConfirmAction;
  /** The members the action will be sent for, never including the admin themselves. */
  members: OrganizationUserView[];
  /** Whether the admin selected their own account, which the action leaves out. */
  selfExcluded: boolean;
  organizationName: string;
  /**
   * Opened from one member's row menu: uses the single-member copy, and keeps the simple dialog
   * with the no-master-password warning inline rather than listing the member in a table.
   */
  single?: boolean;
};

/** An i18n key and its placeholder values. */
type Message = [key: string, ...args: string[]];

/** i18n keys for one action. Singular keys take no count; plural keys take it as `$COUNT$`. */
type ActionCopy = {
  title: [singular: string, plural: string];
  body: (count: number, organizationName: string) => Message;
  noMasterPasswordWarning?: [singular: string, plural: string];
  /**
   * Keys for the row menu's single-member dialog. Its body is the singular body above, unless the
   * member uses Key Connector and the action has a `keyConnectorBody`.
   */
  single: { title: string; noMasterPasswordWarning?: string; keyConnectorBody?: string };
  selfExcluded: string;
  button: string;
  icon: { name: BitwardenIcon; className: string };
};

const COPY: Record<MemberConfirmAction, ActionCopy> = {
  revoke: {
    title: ["revokeAccessForMemberTitle", "revokeAccessForMembersTitle"],
    body: (count, organizationName) => [
      count === 1 ? "revokeMemberConfirmBody" : "revokeMembersConfirmBody",
      organizationName,
    ],
    noMasterPasswordWarning: [
      "revokeMemberNoMasterPasswordWarning",
      "revokeMembersNoMasterPasswordWarning",
    ],
    single: {
      title: "revokeThisMembersAccessTitle",
      noMasterPasswordWarning: "revokeThisMemberNoMasterPasswordWarning",
    },
    selfExcluded: "excludedCantRevokeSelf",
    button: "revoke",
    icon: { name: "bwi-warning", className: "tw-text-warning" },
  },
  remove: {
    title: ["removeMemberCountTitle", "removeMembersCountTitle"],
    body: (count, organizationName) => [
      count === 1 ? "removeMemberConfirmBody" : "removeMembersConfirmBody",
      organizationName,
    ],
    noMasterPasswordWarning: [
      "removeMemberNoMasterPasswordWarning",
      "removeMembersNoMasterPasswordWarning",
    ],
    single: {
      title: "removeMember",
      noMasterPasswordWarning: "removeThisMemberNoMasterPasswordWarning",
      // Removing a Key Connector member permanently deactivates their account.
      keyConnectorBody: "removeUserConfirmationKeyConnector",
    },
    selfExcluded: "excludedCantRemoveSelf",
    button: "remove",
    icon: { name: "bwi-error", className: "tw-text-danger" },
  },
  delete: {
    title: ["deleteMemberAccountCountTitle", "deleteMemberAccountsCountTitle"],
    body: (count) =>
      count === 1
        ? ["deleteMemberAccountConfirmBody"]
        : ["deleteMemberAccountsConfirmBody", count.toString()],
    single: { title: "deleteMemberAccountTitle" },
    selfExcluded: "excludedCantDeleteSelf",
    button: "delete",
    icon: { name: "bwi-error", className: "tw-text-danger" },
  },
};

/**
 * Asks the admin to confirm Revoke, Remove or Delete. Shows the simple dialog unless some members
 * would be locked out for lack of a master password, in which case it lists them in the full
 * dialog. From a row menu ({@link MemberActionConfirmParams.single}) it always shows the simple
 * dialog, with that warning inline. Closes with `true` when the admin confirms.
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

  private readonly copy = COPY[this.params.action];

  /** Needs confirmation and Active members without a master password, who'd be locked out. */
  protected readonly withoutMasterPassword: OrganizationUserView[] =
    this.copy.noMasterPasswordWarning == null
      ? []
      : this.params.members.filter(
          (member) =>
            [OrganizationUserStatusType.Accepted, OrganizationUserStatusType.Confirmed].includes(
              member.status,
            ) && member.hasMasterPassword === false,
        );

  protected readonly table = defineTable<OrganizationUserView, "member" | "details">(
    signal(this.withoutMasterPassword),
  );

  /** Simple layout unless there's a table to show. A single member's warning goes inline. */
  protected readonly layout: "simple" | "full" =
    !this.params.single && this.withoutMasterPassword.length > 0 ? "full" : "simple";

  protected readonly title = this.params.single
    ? this.i18nService.t(this.copy.single.title)
    : this.counted(this.copy.title, this.params.members.length);
  protected readonly body = this.bodyText();
  protected readonly noMasterPasswordWarning = this.noMasterPasswordWarningText();
  protected readonly selfExcludedMessage = this.copy.selfExcluded;
  protected readonly buttonLabel = this.copy.button;
  protected readonly icon = this.copy.icon;

  protected confirm(): void {
    void this.dialogRef.close(true);
  }

  protected cancel(): void {
    void this.dialogRef.close(false);
  }

  private bodyText(): string {
    const keyConnectorBody = this.copy.single.keyConnectorBody;
    if (this.params.single && keyConnectorBody && this.params.members[0]?.usesKeyConnector) {
      return this.i18nService.t(keyConnectorBody);
    }
    return this.i18nService.t(
      ...this.copy.body(this.params.members.length, this.params.organizationName),
    );
  }

  /** The lock-out warning, or `undefined` when no member would be locked out. */
  private noMasterPasswordWarningText(): string | undefined {
    if (this.withoutMasterPassword.length === 0) {
      return undefined;
    }
    if (this.params.single) {
      const key = this.copy.single.noMasterPasswordWarning;
      return key == null ? undefined : this.i18nService.t(key);
    }
    return this.copy.noMasterPasswordWarning
      ? this.counted(this.copy.noMasterPasswordWarning, this.withoutMasterPassword.length)
      : undefined;
  }

  /** Picks the singular key, which takes no count, or the plural key, which takes `count`. */
  private counted([singular, plural]: [string, string], count: number): string {
    return count === 1
      ? this.i18nService.t(singular)
      : this.i18nService.t(plural, count.toString());
  }

  static open(dialogService: DialogService, config: DialogConfig<MemberActionConfirmParams>) {
    return dialogService.open<boolean, MemberActionConfirmParams>(
      MemberActionConfirmDialogComponent,
      config,
    );
  }
}
