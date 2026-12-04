import { TemplatePortal } from "@angular/cdk/portal";
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  output,
  TemplateRef,
  viewChild,
  ViewContainerRef,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom, map, Observable, of } from "rxjs";

import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { OrganizationMetadataServiceAbstraction } from "@bitwarden/common/billing/abstractions/organization-metadata.service.abstraction";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  BitTableV2Component,
  type BitwardenIcon,
  BulkActionComponent,
  BulkActionsBarComponent,
  BulkAdditionalActionComponent,
  LayoutFooterService,
  ToastService,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import {
  BillingConstraintService,
  SeatLimitAction,
} from "@bitwarden/web-vault/app/billing/members/billing-constraint/billing-constraint.service";

import { MaxCheckedCount } from "../../../common/people-table-data-source";
import { OrganizationUserView } from "../../core/views/organization-user.view";
import { MemberActionsService } from "../services/member-actions/member-actions.service";
import { BulkActionResult, failUnreported } from "../services/member-actions/member-actions.types";
import { MemberDialogManagerService } from "../services/member-dialog-manager/member-dialog-manager.service";

import { MemberConfirmAction } from "./dialogs/member-action-confirm-dialog.component";

export type MemberBulkAction =
  | "invite"
  | "confirm"
  | "resendInvite"
  | "restore"
  | "revoke"
  | "addToSecretsManager"
  | "addToPrivilegedControls"
  | "remove"
  | "delete";

type ActionRule = {
  action: MemberBulkAction;
  canPerformAction: (member: OrganizationUserView, organization: Organization) => boolean;
  /** The admin is left out of the action rather than blocking it. */
  excludesSelf?: true;
};

/** Array order is the bar order. */
const ACTION_RULES: ActionRule[] = [
  { action: "invite", canPerformAction: (member) => member.canSendInvite },
  { action: "confirm", canPerformAction: (member) => member.canConfirm },
  { action: "resendInvite", canPerformAction: (member) => member.canReinvite },
  { action: "restore", canPerformAction: (member, org) => member.canRestoreAccess(org) },
  {
    action: "revoke",
    canPerformAction: (member, org) => member.canRevokeAccess(org),
    excludesSelf: true,
  },
  {
    action: "addToSecretsManager",
    canPerformAction: (member, org) => member.canAddToSecretsManager(org),
  },
  {
    action: "addToPrivilegedControls",
    canPerformAction: (member, org) => member.canAddToPrivilegedControls(org),
  },
  {
    action: "remove",
    canPerformAction: (member, org) => member.canRemoveFromOrg(org),
    excludesSelf: true,
  },
  {
    action: "delete",
    canPerformAction: (member, org) => member.canDeleteAccount(org),
    excludesSelf: true,
  },
];

const DESTRUCTIVE_ACTIONS: ReadonlySet<MemberBulkAction> = new Set(["revoke", "remove", "delete"]);

/** Remove and Delete move into the bar's menu when a non-destructive action applies. */
const MENU_WHEN_MIXED: ReadonlySet<MemberBulkAction> = new Set(["remove", "delete"]);

const ACTION_DISPLAY: Record<MemberBulkAction, { labelKey: string; icon: BitwardenIcon }> = {
  invite: { labelKey: "invite", icon: "bwi-envelope" },
  confirm: { labelKey: "confirm", icon: "bwi-check" },
  resendInvite: { labelKey: "resendInvite", icon: "bwi-envelope" },
  restore: { labelKey: "restoreAccess", icon: "bwi-plus-circle" },
  revoke: { labelKey: "revokeAccess", icon: "bwi-minus-circle" },
  addToSecretsManager: { labelKey: "addToSecretsManager", icon: "bwi-cog" },
  addToPrivilegedControls: { labelKey: "addToPrivilegedControls", icon: "bwi-key" },
  remove: { labelKey: "removeFromOrg", icon: "bwi-clear" },
  delete: { labelKey: "delete", icon: "bwi-trash" },
};

/** The toast, and the failure dialog's title and summary, for one action's outcome. */
type ResultCopy = {
  success: (count: number) => string;
  failureTitle: (failed: number) => string;
  failureSummary: (failed: number, succeeded: number) => string;
};

type BarAction = {
  action: MemberBulkAction;
  labelKey: string;
  icon: BitwardenIcon;
  /** Destructive actions use the danger menu item when they sit in the bar's menu. */
  variant: "primary" | "danger";
  run: () => void;
};

/**
 * Whether every selected member qualifies for the rule's action, leaving the admin out when the
 * action excludes them. At least one member must remain, since an empty target list never qualifies.
 */
function qualifies(
  { canPerformAction, excludesSelf }: ActionRule,
  members: readonly OrganizationUserView[],
  organization: Organization,
): boolean {
  let hasTarget = false;
  for (const member of members) {
    if (excludesSelf && member.isSelf(organization)) {
      continue;
    }
    if (!canPerformAction(member, organization)) {
      return false;
    }
    hasTarget = true;
  }
  return hasTarget;
}

/**
 * The Members v2 bulk actions bar. Shows the actions every selected member qualifies for, worked
 * out from the table's selection, so it updates on every selection change. Must sit inside the
 * members `bit-table-v2` (projected as its `bit-bulk-actions-bar`), which it reads the selection
 * and the display order from.
 */
@Component({
  selector: "app-members-bulk-actions-bar",
  templateUrl: "members-bulk-actions-bar.component.html",
  imports: [BulkActionsBarComponent, BulkActionComponent, BulkAdditionalActionComponent, I18nPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MembersBulkActionsBarComponent {
  private readonly table = inject<BitTableV2Component<OrganizationUserView>>(BitTableV2Component);
  private readonly memberActionsService = inject(MemberActionsService);
  private readonly memberDialogManager = inject(MemberDialogManagerService);
  private readonly billingConstraint = inject(BillingConstraintService);
  private readonly organizationMetadataService = inject(OrganizationMetadataServiceAbstraction);
  private readonly configService = inject(ConfigService);
  private readonly i18nService = inject(I18nService);
  private readonly toastService = inject(ToastService);
  private readonly viewContainerRef = inject(ViewContainerRef);
  private readonly layoutFooter = inject(LayoutFooterService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly barTemplate = viewChild.required<TemplateRef<unknown>>("bar");

  readonly organization = input.required<Organization>();

  /** Emits once an action has run and the selection is cleared, so the page reloads members. */
  readonly actionCompleted = output<void>();

  protected readonly isProcessing = this.memberActionsService.isProcessing;

  private readonly pamFlagEnabled = toSignal(this.configService.getFeatureFlag$(FeatureFlag.Pam), {
    initialValue: false,
  });

  constructor() {
    // Rendered into the layout's footer region rather than inline: inside the table, the bar's
    // `position: fixed` resolves against the `cdk-virtual-scrollable` <main> (its `contain: strict`
    // makes it the containing block), which scrolls the bar with the content and centers it on the
    // viewport instead of the main content column. The portal keeps this component's injector, so
    // the bar still reads the enclosing table's selection.
    afterNextRender(() => {
      const portal = new TemplatePortal(this.barTemplate(), this.viewContainerRef);
      this.layoutFooter.attach(portal);
      this.destroyRef.onDestroy(() => this.layoutFooter.detach(portal));
    });
  }

  private readonly selection = computed(() => this.table.selectionModel()?.selected() ?? []);

  /** The actions whose conditions every selected member meets, in bar order. */
  protected readonly available = computed<MemberBulkAction[]>(() => {
    const members = this.selection();
    const organization = this.organization();
    return ACTION_RULES.filter(
      ({ action }) => action !== "addToPrivilegedControls" || this.pamFlagEnabled(),
    )
      .filter((rule) => qualifies(rule, members, organization))
      .map(({ action }) => action);
  });

  private readonly hasNonDestructiveAction = computed(() =>
    this.available().some((action) => !DESTRUCTIVE_ACTIONS.has(action)),
  );

  /** Shown in the bar, overflowing into its menu only when they don't fit. */
  protected readonly inlineActions = computed(() =>
    this.available()
      .filter((action) => !this.hasNonDestructiveAction() || !MENU_WHEN_MIXED.has(action))
      .map((action) => this.toBarAction(action)),
  );

  /** Always in the bar's menu: Remove and Delete alongside a non-destructive action. */
  protected readonly menuActions = computed(() =>
    this.hasNonDestructiveAction()
      ? this.available()
          .filter((action) => MENU_WHEN_MIXED.has(action))
          .map((action) => this.toBarAction(action))
      : [],
  );

  private readonly runners: Partial<Record<MemberBulkAction, () => Promise<void>>> = {
    invite: () => this.invite(),
    confirm: () => this.confirm(),
    resendInvite: () => this.resendInvite(),
    restore: () => this.restore(),
    revoke: () => this.confirmDestructive("revoke"),
    remove: () => this.confirmDestructive("remove"),
    delete: () => this.confirmDestructive("delete"),
  };

  private toBarAction(action: MemberBulkAction): BarAction {
    return {
      action,
      ...ACTION_DISPLAY[action],
      variant: DESTRUCTIVE_ACTIONS.has(action) ? "danger" : "primary",
      // Add to Secrets Manager and Add to Privileged Controls are wired in a later ticket of this
      // stack; until then they show but do nothing.
      run: () => void this.runners[action]?.(),
    };
  }

  private async invite(): Promise<void> {
    const organization = this.organization();
    if (await this.seatLimitBlocks(organization, "invite")) {
      return;
    }

    const members = this.limitToMaxChecked(this.selectedInTableOrder());
    await this.runAction(
      members,
      this.memberActionsService.bulkSendInvite(
        organization,
        members.map((member) => member.id),
      ),
      this.inviteCopy,
    );
  }

  /**
   * Fetches the keys once, has the admin verify each fingerprint phrase, then confirms with those
   * same keys. Members without a usable key are left out and reported as failed. Cancelling sends
   * nothing and keeps the selection.
   */
  private async confirm(): Promise<void> {
    const organization = this.organization();
    const members = this.limitToMaxChecked(this.selectedInTableOrder());
    const { withKey, withoutKey } = await firstValueFrom(
      this.memberActionsService.getConfirmKeys(organization, members),
    );

    if (withKey.length === 0) {
      const nothingSent = new BulkActionResult();
      nothingSent.failed = withoutKey;
      await this.runAction(members, of(nothingSent), this.confirmCopy);
      return;
    }

    // Every withKey entry is one of `members`, so this shows exactly the keys that get used.
    const fingerprints = new Map(withKey.map((entry) => [entry.id, entry.fingerprint]));
    const approved = await this.memberDialogManager.openBulkConfirmFingerprintDialog(
      members.flatMap((member) => {
        const fingerprint = fingerprints.get(member.id);
        return fingerprint == null ? [] : [{ member, fingerprint }];
      }),
    );
    if (!approved) {
      return;
    }

    await this.runAction(
      members,
      this.memberActionsService.bulkConfirm(organization, withKey).pipe(
        map((result) => ({
          successful: result.successful,
          failed: [...result.failed, ...withoutKey],
        })),
      ),
      this.confirmCopy,
    );
  }

  /** Sends to every selected member, in batches, rather than stopping at {@link MaxCheckedCount}. */
  private async resendInvite(): Promise<void> {
    const members = this.selectedInTableOrder();
    await this.runAction(
      members,
      this.memberActionsService.bulkReinvite(this.organization(), members, { offerRetry: false }),
      this.inviteCopy,
    );
  }

  private async restore(): Promise<void> {
    const organization = this.organization();
    if (await this.seatLimitBlocks(organization, "restore")) {
      return;
    }

    const members = this.limitToMaxChecked(this.selectedInTableOrder());
    await this.runAction(
      members,
      this.memberActionsService.bulkRestore(
        organization,
        members.map((member) => member.id),
      ),
      this.restoreCopy,
    );
  }

  /**
   * Confirms Revoke, Remove or Delete, then sends it. The admin's own account is left out: the
   * dialog counts one fewer member and says why, and nothing is sent for it.
   */
  private async confirmDestructive(action: MemberConfirmAction): Promise<void> {
    const organization = this.organization();
    const selected = this.selectedInTableOrder();
    const targets = selected.filter((member) => !member.isSelf(organization));
    // The dialog counts the first {@link MaxCheckedCount}; the rest are only unselected once the
    // admin confirms, so cancelling leaves the selection as it was.
    const members = targets.slice(0, MaxCheckedCount);

    const confirmed = await this.memberDialogManager.openMemberActionConfirm(organization, {
      action,
      members,
      selfExcluded: targets.length < selected.length,
      organizationName: organization.name,
    });
    if (!confirmed) {
      return;
    }

    this.limitToMaxChecked(targets);
    await this.runAction(
      members,
      this.destructiveRequest(action, organization, members),
      this.destructiveCopy[action],
    );
  }

  private destructiveRequest(
    action: MemberConfirmAction,
    organization: Organization,
    members: OrganizationUserView[],
  ): Observable<BulkActionResult> {
    switch (action) {
      case "revoke":
        return this.memberActionsService.bulkRevoke(organization, members);
      case "remove":
        return this.memberActionsService.bulkRemove(organization, members);
      case "delete":
        return this.memberActionsService.bulkDelete(organization, members);
    }
  }

  /**
   * Sends without a confirmation dialog, then toasts when every member succeeded or lists the
   * failures. Either way the selection clears and the members reload.
   */
  private async runAction(
    members: OrganizationUserView[],
    request: Observable<BulkActionResult>,
    copy: ResultCopy,
  ): Promise<void> {
    const result = failUnreported(
      members.map((member) => member.id),
      await firstValueFrom(request),
      this.i18nService.t("bulkFilteredMessage"),
    );

    if (result.failed.length === 0) {
      this.toastService.showToast({
        variant: "success",
        message: copy.success(result.successful.length),
      });
    } else {
      const failedIds = new Set(result.failed.map((row) => row.id));
      await this.memberDialogManager.openBulkActionFailureDialog(
        members.filter((member) => failedIds.has(member.id)),
        result.failed,
        copy.failureTitle(result.failed.length),
        copy.failureSummary(result.failed.length, result.successful.length),
      );
    }

    this.table.selectionModel()?.clear();
    this.actionCompleted.emit();
  }

  /**
   * The selected members in the table's display order. The selection keeps click order, so it's
   * sorted against the table's rows; selected members the filters now hide follow the visible ones.
   */
  private selectedInTableOrder(): OrganizationUserView[] {
    const selected = new Set(this.selection());
    const visible = this.table.sorted().filter((row) => selected.has(row));
    const visibleSet = new Set(visible);
    return [...visible, ...this.selection().filter((member) => !visibleSet.has(member))];
  }

  /** Keeps the first {@link MaxCheckedCount} members and unselects the rest, as the v1 page does. */
  private limitToMaxChecked(members: OrganizationUserView[]): OrganizationUserView[] {
    const excess = members.slice(MaxCheckedCount);
    if (excess.length > 0) {
      this.table.selectionModel()?.deselect(...excess);
    }
    return members.slice(0, MaxCheckedCount);
  }

  /** Runs the existing seat limit flow, as the row actions and the v1 page do. */
  private async seatLimitBlocks(
    organization: Organization,
    action: SeatLimitAction,
  ): Promise<boolean> {
    const billingMetadata = await firstValueFrom(
      this.organizationMetadataService.getOrganizationMetadata$(organization.id),
    );
    const seatLimitResult = this.billingConstraint.checkSeatLimit(organization, billingMetadata);
    return await this.billingConstraint.seatLimitReached(seatLimitResult, organization, action);
  }

  /** Resend invite uses Invite's copy. */
  private readonly inviteCopy: ResultCopy = {
    success: (count) =>
      count === 1
        ? this.i18nService.t("inviteSentToast")
        : this.i18nService.t("invitesSentToast", count.toString()),
    failureTitle: (failed) =>
      failed === 1
        ? this.i18nService.t("inviteDidNotSendTitle")
        : this.i18nService.t("invitesDidNotSendTitle", failed.toString()),
    failureSummary: (failed, succeeded) =>
      this.i18nService.t("invitesDidNotSendSummary", failed.toString(), succeeded.toString()),
  };

  private readonly confirmCopy: ResultCopy = {
    success: (count) =>
      count === 1
        ? this.i18nService.t("memberConfirmedToast")
        : this.i18nService.t("membersConfirmedToast", count.toString()),
    failureTitle: (failed) =>
      failed === 1
        ? this.i18nService.t("memberNotConfirmedTitle")
        : this.i18nService.t("membersNotConfirmedTitle", failed.toString()),
    failureSummary: (failed, succeeded) =>
      this.i18nService.t("membersNotConfirmedSummary", failed.toString(), succeeded.toString()),
  };

  private readonly restoreCopy: ResultCopy = {
    success: (count) =>
      count === 1
        ? this.i18nService.t("memberRestoredToast")
        : this.i18nService.t("membersRestoredToast", count.toString()),
    failureTitle: (failed) =>
      failed === 1
        ? this.i18nService.t("memberAccessNotRestoredTitle")
        : this.i18nService.t("membersAccessNotRestoredTitle", failed.toString()),
    failureSummary: (failed, succeeded) =>
      this.i18nService.t("membersNotRestoredSummary", failed.toString(), succeeded.toString()),
  };

  private readonly revokeCopy: ResultCopy = {
    success: (count) =>
      count === 1
        ? this.i18nService.t("memberRevokedToast")
        : this.i18nService.t("membersRevokedToast", count.toString()),
    failureTitle: (failed) =>
      failed === 1
        ? this.i18nService.t("memberNotRevokedTitle")
        : this.i18nService.t("membersNotRevokedTitle", failed.toString()),
    failureSummary: (failed, succeeded) =>
      this.i18nService.t("membersNotRevokedSummary", failed.toString(), succeeded.toString()),
  };

  private readonly removeCopy: ResultCopy = {
    success: (count) =>
      count === 1
        ? this.i18nService.t("memberRemovedFromOrgToast")
        : this.i18nService.t("membersRemovedFromOrgToast", count.toString()),
    failureTitle: (failed) =>
      failed === 1
        ? this.i18nService.t("memberNotRemovedTitle")
        : this.i18nService.t("membersNotRemovedTitle", failed.toString()),
    failureSummary: (failed, succeeded) =>
      this.i18nService.t("membersNotRemovedSummary", failed.toString(), succeeded.toString()),
  };

  private readonly deleteCopy: ResultCopy = {
    success: (count) =>
      count === 1
        ? this.i18nService.t("memberAccountDeletedToast")
        : this.i18nService.t("memberAccountsDeletedToast", count.toString()),
    failureTitle: (failed) =>
      failed === 1
        ? this.i18nService.t("memberNotDeletedTitle")
        : this.i18nService.t("membersNotDeletedTitle", failed.toString()),
    failureSummary: (failed, succeeded) =>
      this.i18nService.t("membersNotDeletedSummary", failed.toString(), succeeded.toString()),
  };

  private readonly destructiveCopy: Record<MemberConfirmAction, ResultCopy> = {
    revoke: this.revokeCopy,
    remove: this.removeCopy,
    delete: this.deleteCopy,
  };
}
