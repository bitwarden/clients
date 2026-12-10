import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { OrganizationUserStatusType } from "@bitwarden/common/admin-console/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  ProviderUserStatusType,
  ProviderUserUserDetailsResponse,
} from "@bitwarden/common/provider";
import {
  AvatarModule,
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitTableV2Component,
  ButtonModule,
  CalloutModule,
  defineTable,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogService,
  IconModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { OrganizationUserView } from "../../../core/views/organization-user.view";
import { AvatarIdPipe } from "../../pipes/avatar-id.pipe";

export interface BulkUserDetails {
  id: string;
  /**
   * The user's account id. Used (along with `avatarColor`) to keep the avatar color consistent
   * with the one shown on the members list, which is keyed off of the account id rather than the
   * org/provider user id.
   */
  userId?: string;
  name: string | undefined;
  email: string;
  status: OrganizationUserStatusType | ProviderUserStatusType;
  hasMasterPassword?: boolean;
  claimedByOrganization?: boolean;
  avatarColor?: string;
}

type BulkStatusEntry = {
  user: BulkUserDetails;
  error: boolean;
  message: string;
};

/**
 * The outcome of a bulk operation for one member. The API reports success as an empty error and
 * the SDK by omitting it, so both mean the member succeeded.
 */
export type BulkStatusResult = {
  id: string;
  error?: string;
};

export type BulkStatusDialogData = {
  users: Array<OrganizationUserView | ProviderUserUserDetailsResponse>;
  filteredUsers: Array<OrganizationUserView | ProviderUserUserDetailsResponse>;
  request: Promise<BulkStatusResult[]>;
  successfulMessage: string;
  /** Replaces the default "Bulk action status" title. */
  title?: string;
  /**
   * A line above the members, such as "1 invite didn't send | 1 invite sent". Also labels the
   * second column "Reason" rather than "Status", since only failed members are listed.
   */
  summary?: BulkStatusSummary;
  /**
   * Adds a primary button with this label that closes the dialog with `true`, so the caller can
   * retry the failed members. Close becomes the secondary button.
   */
  retryLabel?: string;
};

/** How many members failed and succeeded, each already worded. `succeeded` is left out when none did. */
export type BulkStatusSummary = {
  failed: string;
  succeeded?: string;
};

@Component({
  selector: "member-bulk-status",
  templateUrl: "bulk-status.component.html",
  standalone: true,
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
    CalloutModule,
    DialogModule,
    I18nPipe,
    IconModule,
    TypographyModule,
    UserNamePipe,
  ],
})
export class BulkStatusComponent {
  private readonly data = inject<BulkStatusDialogData>(DIALOG_DATA);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);

  protected readonly title = this.data.title ?? this.i18nService.t("bulkConfirmStatus");
  protected readonly summary = this.data.summary;
  protected readonly retryLabel = this.data.retryLabel;
  protected readonly statusHeader = this.data.summary ? "reason" : "status";
  protected readonly users = signal<BulkStatusEntry[] | undefined>(undefined);
  protected readonly loading = signal(false);
  protected readonly table = defineTable<BulkStatusEntry>(computed(() => this.users() ?? []));

  constructor() {
    void this.showBulkStatus(this.data);
  }

  async showBulkStatus(data: BulkStatusDialogData) {
    this.loading.set(true);
    try {
      const response = await data.request;
      const keyedErrors: Record<string, string> = (response ?? [])
        .filter((r) => r.error !== undefined && r.error !== "")
        .reduce((a, x) => ({ ...a, [x.id]: x.error }), {});
      const keyedFilteredUsers: Record<
        string,
        OrganizationUserView | ProviderUserUserDetailsResponse
      > = data.filteredUsers.reduce((a, x) => ({ ...a, [x.id]: x }), {});

      this.users.set(
        data.users.map((user) => {
          let message = keyedErrors[user.id] ?? data.successfulMessage;
          if (!Object.prototype.hasOwnProperty.call(keyedFilteredUsers, user.id)) {
            message = this.i18nService.t("bulkFilteredMessage");
          }

          return {
            user: user,
            error: Object.prototype.hasOwnProperty.call(keyedErrors, user.id),
            message: message,
          };
        }),
      );
      this.loading.set(false);
    } catch (e) {
      this.logService.error(e);
    }
  }

  static open(dialogService: DialogService, config: DialogConfig<BulkStatusDialogData>) {
    return dialogService.open(BulkStatusComponent, config);
  }
}
