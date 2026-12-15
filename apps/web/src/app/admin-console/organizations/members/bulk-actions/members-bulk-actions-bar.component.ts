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
import { BulkStatusSummary } from "../components/bulk/bulk-status.component";
import { MemberActionsService } from "../services/member-actions/member-actions.service";
import { BulkActionResult, failUnreported } from "../services/member-actions/member-actions.types";
import { MemberDialogManagerService } from "../services/member-dialog-manager/member-dialog-manager.service";

import { BulkAddProduct } from "./dialogs/bulk-add-to-product-dialog.component";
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

/** The wording of one action's outcome, for the toast and the failure dialog. */
type ResultCopy = {
  success: (count: number) => string;
  failureTitle: (failed: number) => string;
  /**
   * The failure dialog's counts. Defaults to {@link failureTitle} for the failed count and
   * {@link success} for the succeeded count.
   */
  failureSummary?: (failed: number, succeeded: number) => BulkStatusSummary;
};

/** Lets the failure dialog send an action again to the members it failed for. */
type RetryDefinition = {
  /** The failure dialog's retry button. */
  label: string;
  request: (failedMembers: OrganizationUserView[]) => Observable<BulkActionResult>;
};

/** Who an action applies to and how it shows in the bar. */
type ActionDefinitionBase = {
  action: MemberBulkAction;
  labelKey: string;
  icon: BitwardenIcon;
  canPerformAction: (member: OrganizationUserView, organization: Organization) => boolean;
  /** The admin is left out of the action rather than blocking it. */
  excludesSelf?: true;
  /** Hides the action entirely when false, e.g. behind a feature flag. */
  isEnabled?: () => boolean;
};

/** Runs its own flow when clicked. */
type DirectActionDefinition = ActionDefinitionBase & {
  kind: "direct";
  /** Unset while the action shows but isn't wired yet. */
  run?: () => Promise<void>;
};

/** Confirmed in the confirmation dialog, then sent and reported the same way as the others. */
type DestructiveActionDefinition = ActionDefinitionBase & {
  kind: "destructive";
  action: MemberConfirmAction;
  /** Moves into the bar's menu when a non-destructive action applies. */
  menuWhenMixed: boolean;
  request: (
    organization: Organization,
    members: OrganizationUserView[],
  ) => Observable<BulkActionResult>;
  copy: ResultCopy;
};

type ActionDefinition = DirectActionDefinition | DestructiveActionDefinition;

type BarAction = {
  action: MemberBulkAction;
  labelKey: string;
  icon: BitwardenIcon;
  /** Destructive actions use the danger menu item when they sit in the bar's menu. */
  variant: "primary" | "danger";
  run: () => void;
};

function inMenuWhenMixed(definition: ActionDefinition): boolean {
  return definition.kind === "destructive" && definition.menuWhenMixed;
}

/**
 * Whether every selected member qualifies for the action, leaving the admin out when the
 * action excludes them. At least one member must remain, since an empty target list never qualifies.
 */
function qualifies(
  { canPerformAction, excludesSelf }: ActionDefinition,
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

  /** Every bulk action and how it's handled. Array order is the bar order. */
  private readonly actions: readonly ActionDefinition[] = [
    {
      kind: "direct",
      action: "invite",
      labelKey: "invite",
      icon: "bwi-envelope",
      canPerformAction: (member) => member.canSendInvite,
      run: () => this.invite(),
    },
    {
      kind: "direct",
      action: "confirm",
      labelKey: "confirm",
      icon: "bwi-check",
      canPerformAction: (member) => member.canConfirm,
      run: () => this.confirm(),
    },
    {
      kind: "direct",
      action: "resendInvite",
      labelKey: "resendInvite",
      icon: "bwi-envelope",
      canPerformAction: (member) => member.canReinvite,
      run: () => this.resendInvite(),
    },
    {
      kind: "direct",
      action: "restore",
      labelKey: "restoreAccess",
      icon: "bwi-plus-circle",
      canPerformAction: (member, org) => member.canRestoreAccess(org),
      run: () => this.restore(),
    },
    {
      kind: "destructive",
      action: MemberConfirmAction.Revoke,
      labelKey: "revokeAccess",
      icon: "bwi-minus-circle",
      canPerformAction: (member, org) => member.canRevokeAccess(org),
      excludesSelf: true,
      menuWhenMixed: false,
      request: (organization, members) =>
        this.memberActionsService.bulkRevoke(organization, members),
      copy: {
        success: (count) => this.resolvePlural("memberRevokedToast", "membersRevokedToast", count),
        failureTitle: (failed) =>
          this.resolvePlural("memberNotRevokedTitle", "membersNotRevokedTitle", failed),
      },
    },
    {
      kind: "direct",
      action: "addToSecretsManager",
      labelKey: "addToSecretsManager",
      icon: "bwi-cog",
      canPerformAction: (member, org) => member.canAddToSecretsManager(org),
      run: () => this.addToProduct("secretsManager"),
    },
    {
      kind: "direct",
      action: "addToPrivilegedControls",
      labelKey: "addToPrivilegedControls",
      icon: "bwi-key",
      canPerformAction: (member, org) => member.canAddToPrivilegedControls(org),
      isEnabled: () => this.pamFlagEnabled(),
      run: () => this.addToProduct("privilegedControls"),
    },
    {
      kind: "destructive",
      action: MemberConfirmAction.Remove,
      labelKey: "removeFromOrg",
      icon: "bwi-clear",
      canPerformAction: (member, org) => member.canRemoveFromOrg(org),
      excludesSelf: true,
      menuWhenMixed: true,
      request: (organization, members) =>
        this.memberActionsService.bulkRemove(organization, members),
      copy: {
        success: (count) =>
          this.resolvePlural("memberRemovedFromOrgToast", "membersRemovedFromOrgToast", count),
        failureTitle: (failed) =>
          this.resolvePlural("memberNotRemovedTitle", "membersNotRemovedTitle", failed),
      },
    },
    {
      kind: "destructive",
      action: MemberConfirmAction.Delete,
      labelKey: "delete",
      icon: "bwi-trash",
      canPerformAction: (member, org) => member.canDeleteAccount(org),
      excludesSelf: true,
      menuWhenMixed: true,
      request: (organization, members) =>
        this.memberActionsService.bulkDelete(organization, members),
      copy: {
        success: (count) =>
          this.resolvePlural("memberAccountDeletedToast", "memberAccountsDeletedToast", count),
        failureTitle: (failed) =>
          this.resolvePlural("memberNotDeletedTitle", "membersNotDeletedTitle", failed),
      },
    },
  ];

  /** The actions whose conditions every selected member meets, in bar order. */
  protected readonly available = computed<ActionDefinition[]>(() => {
    const members = this.selection();
    const organization = this.organization();
    return this.actions.filter(
      (definition) =>
        (definition.isEnabled?.() ?? true) && qualifies(definition, members, organization),
    );
  });

  private readonly hasNonDestructiveAction = computed(() =>
    this.available().some((definition) => definition.kind !== "destructive"),
  );

  /** Shown in the bar, overflowing into its menu only when they don't fit. */
  protected readonly inlineActions = computed(() =>
    this.available()
      .filter((definition) => !this.hasNonDestructiveAction() || !inMenuWhenMixed(definition))
      .map((definition) => this.toBarAction(definition)),
  );

  /** Always in the bar's menu: Remove and Delete alongside a non-destructive action. */
  protected readonly menuActions = computed(() =>
    this.hasNonDestructiveAction()
      ? this.available()
          .filter(inMenuWhenMixed)
          .map((definition) => this.toBarAction(definition))
      : [],
  );

  private toBarAction(definition: ActionDefinition): BarAction {
    return {
      action: definition.action,
      labelKey: definition.labelKey,
      icon: definition.icon,
      variant: definition.kind === "destructive" ? "danger" : "primary",
      run: () =>
        void (definition.kind === "destructive"
          ? this.confirmDestructive(definition)
          : definition.run?.()),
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

  /**
   * Sends to every selected member, in batches, rather than stopping at {@link MaxCheckedCount}.
   * The failure dialog offers to resend to the members whose invite didn't send.
   */
  private async resendInvite(): Promise<void> {
    const organization = this.organization();
    const reinvite = (members: OrganizationUserView[]) =>
      this.memberActionsService.bulkReinvite(organization, members, { offerRetry: false });

    const members = this.selectedInTableOrder();
    await this.runAction(members, reinvite(members), this.inviteCopy, {
      label: this.i18nService.t("bulkResendInvitations"),
      request: reinvite,
    });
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
   * Lists the members for the admin to approve, then gives them access to the product. Cancelling
   * sends nothing and keeps the selection.
   */
  private async addToProduct(product: BulkAddProduct): Promise<void> {
    const organization = this.organization();
    const members = this.limitToMaxChecked(this.selectedInTableOrder());
    const approved = await this.memberDialogManager.openBulkAddToProductDialog({
      product,
      members,
    });
    if (!approved) {
      return;
    }

    const ids = members.map((member) => member.id);
    await this.runAction(
      members,
      product === "secretsManager"
        ? this.memberActionsService.bulkEnableSecretsManager(organization, ids)
        : this.memberActionsService.bulkEnablePam(organization, ids),
      this.addToProductCopy(this.i18nService.t(product)),
    );
  }

  /**
   * Confirms Revoke, Remove or Delete, then sends it. The admin's own account is left out: the
   * dialog counts one fewer member and says why, and nothing is sent for it.
   */
  private async confirmDestructive({
    action,
    request,
    copy,
  }: DestructiveActionDefinition): Promise<void> {
    const organization = this.organization();
    const selected = this.selectedInTableOrder();
    const targets = selected.filter((member) => !member.isSelf(organization));
    // The dialog counts the first {@link MaxCheckedCount}; the rest are only unselected once the
    // admin confirms, so cancelling leaves the selection as it was.
    const members = targets.slice(0, MaxCheckedCount);

    const confirmed = await this.memberDialogManager.openMemberActionConfirm({
      action,
      members,
      selfExcluded: targets.length < selected.length,
      organizationName: organization.name,
    });
    if (!confirmed) {
      return;
    }

    this.limitToMaxChecked(targets);
    await this.runAction(members, request(organization, members), copy);
  }

  /**
   * Sends without a confirmation dialog, then toasts when every member succeeded or lists the
   * failures. With `retry`, the failure dialog offers to send again to the failed members, and
   * reports that attempt the same way. Either way the selection clears and the members reload.
   */
  private async runAction(
    members: OrganizationUserView[],
    request: Observable<BulkActionResult>,
    copy: ResultCopy,
    retry?: RetryDefinition,
  ): Promise<void> {
    let attempted = members;
    let pending = request;

    for (;;) {
      const result = failUnreported(
        attempted.map((member) => member.id),
        await firstValueFrom(pending),
        this.i18nService.t("bulkFilteredMessage"),
      );

      if (result.failed.length === 0) {
        this.toastService.showToast({
          variant: "success",
          message: copy.success(result.successful.length),
        });
        break;
      }

      const failedIds = new Set(result.failed.map((row) => row.id));
      const failedMembers = attempted.filter((member) => failedIds.has(member.id));
      const retryRequested = await this.memberDialogManager.openBulkActionFailureDialog(
        failedMembers,
        result.failed,
        copy.failureTitle(result.failed.length),
        copy.failureSummary?.(result.failed.length, result.successful.length) ?? {
          failed: copy.failureTitle(result.failed.length),
          succeeded: copy.success(result.successful.length),
        },
        retry?.label,
      );

      if (!retryRequested || retry == null) {
        break;
      }
      attempted = failedMembers;
      pending = retry.request(failedMembers);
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

  /** Picks the singular key for a count of 1, otherwise the plural key with the count as its placeholder. */
  private resolvePlural(singularKey: string, pluralKey: string, count: number): string {
    return count === 1
      ? this.i18nService.t(singularKey)
      : this.i18nService.t(pluralKey, count.toString());
  }

  /** Resend invite uses Invite's copy. */
  private readonly inviteCopy: ResultCopy = {
    success: (count) => this.resolvePlural("inviteSentToast", "invitesSentToast", count),
    failureTitle: (failed) =>
      this.resolvePlural("inviteDidNotSendTitle", "invitesDidNotSendTitle", failed),
    failureSummary: (failed, succeeded) => ({
      failed: this.resolvePlural("inviteDidNotSendCount", "invitesDidNotSendCount", failed),
      succeeded: this.resolvePlural("inviteSentCount", "invitesSentCount", succeeded),
    }),
  };

  private readonly confirmCopy: ResultCopy = {
    success: (count) => this.resolvePlural("memberConfirmedToast", "membersConfirmedToast", count),
    failureTitle: (failed) =>
      this.resolvePlural("memberNotConfirmedTitle", "membersNotConfirmedTitle", failed),
    failureSummary: (failed, succeeded) => ({
      failed: this.resolvePlural("memberNotConfirmedCount", "membersNotConfirmedCount", failed),
      succeeded: this.resolvePlural("memberConfirmedCount", "membersConfirmedCount", succeeded),
    }),
  };

  /** Add to Secrets Manager and Add to Privileged Controls, with the product's name filled in. */
  private addToProductCopy(productName: string): ResultCopy {
    return {
      success: (count) =>
        count === 1
          ? this.i18nService.t("memberAddedToProductToast", productName)
          : this.i18nService.t("membersAddedToProductToast", count.toString(), productName),
      failureTitle: (failed) =>
        failed === 1
          ? this.i18nService.t("memberNotAddedToProductTitle", productName)
          : this.i18nService.t("membersNotAddedToProductTitle", failed.toString(), productName),
      failureSummary: (failed, succeeded) => ({
        failed: this.resolvePlural("memberNotAddedCount", "membersNotAddedCount", failed),
        succeeded: this.resolvePlural("memberAddedCount", "membersAddedCount", succeeded),
      }),
    };
  }

  private readonly restoreCopy: ResultCopy = {
    success: (count) => this.resolvePlural("memberRestoredToast", "membersRestoredToast", count),
    failureTitle: (failed) =>
      this.resolvePlural("memberAccessNotRestoredTitle", "membersAccessNotRestoredTitle", failed),
    failureSummary: (failed, succeeded) => ({
      failed: this.resolvePlural("memberNotRestoredCount", "membersNotRestoredCount", failed),
      succeeded: this.resolvePlural("memberRestoredCount", "membersRestoredCount", succeeded),
    }),
  };
}
