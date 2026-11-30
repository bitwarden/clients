import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom, map, of, switchMap } from "rxjs";

import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import {
  OrganizationUserStatusType,
  OrganizationUserType,
} from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { SsoLoginServiceAbstraction } from "@bitwarden/common/auth/abstractions/sso-login.service.abstraction";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import {
  BadgeComponent,
  BadgeVariant,
  DialogService,
  IconButtonModule,
  IconModule,
  MenuModule,
  SegmentedCardComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

const roleKeys: Readonly<Record<number, string>> = Object.freeze({
  [OrganizationUserType.Owner]: "owner",
  [OrganizationUserType.Admin]: "admin",
  [OrganizationUserType.User]: "user",
  [OrganizationUserType.Custom]: "custom",
});

type StatusBadge = Readonly<{ key: string; variant: BadgeVariant }>;

type OrganizationRow = Readonly<{
  organization: Organization;
  roleKey: string | null;
  statusBadges: StatusBadge[];
  showUnlinkSso: boolean;
  showLeave: boolean;
}>;

function statusBadges(org: Organization): StatusBadge[] {
  const badges: StatusBadge[] = [];
  if (!org.enabled) {
    badges.push({ key: "organizationIsDisabled", variant: "danger" });
  }
  if (org.status === OrganizationUserStatusType.Revoked) {
    badges.push({ key: "revoked", variant: "danger" });
  } else if (org.status === OrganizationUserStatusType.Accepted) {
    badges.push({ key: "orgMembershipAwaitingConfirmationVfo1", variant: "warning" });
  }
  return badges;
}

/**
 * The organizations the active account belongs to, with the member actions the web vault
 * offers from its organization menu that need no key exchange: unlink SSO and leave.
 */
@Component({
  selector: "app-settings-org-and-misc-organizations",
  templateUrl: "settings-organizations.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BadgeComponent,
    I18nPipe,
    IconButtonModule,
    IconModule,
    MenuModule,
    SegmentedCardComponent,
    TypographyModule,
  ],
})
export class SettingsOrganizationsComponent {
  private readonly accountService = inject(AccountService);
  private readonly organizationService = inject(OrganizationService);
  private readonly organizationApiService = inject(OrganizationApiServiceAbstraction);
  private readonly userDecryptionOptionsService = inject(UserDecryptionOptionsServiceAbstraction);
  private readonly apiService = inject(ApiService);
  private readonly ssoLoginService = inject(SsoLoginServiceAbstraction);
  private readonly syncService = inject(SyncService);
  private readonly dialogService = inject(DialogService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly validationService = inject(ValidationService);

  private readonly userId$ = this.accountService.activeAccount$.pipe(
    map((account) => account?.id ?? null),
  );

  private readonly organizations = toSignal(
    this.userId$.pipe(
      switchMap((userId) =>
        userId == null ? of([]) : this.organizationService.organizations$(userId),
      ),
    ),
    { initialValue: [] as Organization[] },
  );

  /**
   * Same rule as the web vault: users without a master password who unlock with trusted devices
   * or Key Connector cannot leave, since leaving could strand their decryption.
   */
  private readonly canLeaveByDecryption = toSignal(
    this.userId$.pipe(
      switchMap((userId) =>
        userId == null
          ? of(false)
          : this.userDecryptionOptionsService
              .userDecryptionOptionsById$(userId)
              .pipe(
                map(
                  (options) =>
                    (options.trustedDeviceOption == undefined &&
                      options.keyConnectorOption == undefined) ||
                    options.hasMasterPassword,
                ),
              ),
      ),
    ),
    { initialValue: false },
  );

  protected readonly rows = computed<OrganizationRow[]>(() => {
    const organizations = this.organizations();
    const claimingOrgId = organizations.find((o) => o.userIsClaimedByOrganization)?.id;
    const canLeave = this.canLeaveByDecryption();

    return [...organizations]
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))
      .map((organization) => ({
        organization,
        roleKey: roleKeys[organization.type] ?? null,
        statusBadges: statusBadges(organization),
        showUnlinkSso: !!(organization.useSso && organization.identifier && organization.ssoBound),
        showLeave: claimingOrgId !== organization.id && canLeave,
      }));
  });

  /** Only shown when the account belongs to at least one organization. */
  readonly available = computed(() => this.organizations().length > 0);

  protected async leave(org: Organization) {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: org.name,
      content: { key: "leaveOrganizationConfirmation" },
      acceptButtonText: { key: "leaveOrganization" },
      type: "warning",
    });
    if (!confirmed) {
      return;
    }

    try {
      await this.organizationApiService.leave(org.id);
    } catch (e) {
      this.validationService.showError(e);
      return;
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("leftOrganization"),
    });
    await this.removeFromSsoRequiredCache();
  }

  protected async unlinkSso(org: Organization) {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: org.name,
      content: { key: "unlinkSsoConfirmation" },
      acceptButtonText: { key: "unlinkSso" },
      type: "warning",
    });
    if (!confirmed) {
      return;
    }

    try {
      await this.apiService.deleteSsoUser(org.id);
      await this.syncService.fullSync(true);
    } catch (e) {
      this.validationService.showError(e);
      return;
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("unlinkedSso"),
    });
    await this.removeFromSsoRequiredCache();
  }

  private async removeFromSsoRequiredCache() {
    const account = await firstValueFrom(this.accountService.activeAccount$);
    if (account == null) {
      this.logService.error("Active account not found.");
      return;
    }
    try {
      await this.ssoLoginService.removeFromSsoRequiredCacheIfPresent(account.email, account.id);
    } catch (e) {
      this.logService.error(e);
    }
  }
}
