import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom, lastValueFrom, map, of, switchMap } from "rxjs";

import {
  EmergencyAccessAddEditComponent,
  EmergencyAccessAddEditDialogResult,
  EmergencyAccessConfirmComponent,
  EmergencyAccessConfirmDialogResult,
  EmergencyAccessService,
  EmergencyAccessStatusType,
  EmergencyAccessType,
  GranteeEmergencyAccess,
} from "@bitwarden/angular/auth/emergency-access";
import { PremiumBadgeComponent } from "@bitwarden/angular/billing/components/premium-badge";
import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationManagementPreferencesService } from "@bitwarden/common/admin-console/abstractions/organization-management-preferences/organization-management-preferences.service";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import {
  AsyncActionsModule,
  AvatarModule,
  BadgeComponent,
  ButtonModule,
  CalloutModule,
  DialogService,
  IconButtonModule,
  IconModule,
  LinkModule,
  MenuModule,
  SegmentedCardComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  accessLevelKey,
  emergencyAccessAvailable$,
  trustedContactStatusBadge,
} from "./emergency-access-settings.helpers";

/**
 * "Trusted emergency contacts" card: the people the active account has granted emergency
 * access to. Invite, edit, resend, confirm (with fingerprint verification), approve, reject and
 * remove reuse the shared emergency access service and dialogs that back the web vault.
 */
@Component({
  selector: "app-settings-emergency-access-trusted",
  templateUrl: "settings-emergency-access-trusted.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [UserNamePipe],
  imports: [
    AsyncActionsModule,
    AvatarModule,
    BadgeComponent,
    ButtonModule,
    CalloutModule,
    I18nPipe,
    IconButtonModule,
    IconModule,
    LinkModule,
    MenuModule,
    PremiumBadgeComponent,
    SegmentedCardComponent,
    TypographyModule,
  ],
})
export class SettingsEmergencyAccessTrustedComponent implements OnInit {
  private readonly emergencyAccessService = inject(EmergencyAccessService);
  private readonly apiService = inject(ApiService);
  private readonly accountService = inject(AccountService);
  private readonly policyService = inject(PolicyService);
  private readonly organizationService = inject(OrganizationService);
  private readonly organizationManagementPreferencesService = inject(
    OrganizationManagementPreferencesService,
  );
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly validationService = inject(ValidationService);
  private readonly userNamePipe = inject(UserNamePipe);

  /** Mac App Store and Microsoft Store builds must not surface purchase prompts such as the badge. */
  protected readonly storeBuild = ipc.platform.isMacAppStore || ipc.platform.isWindowsStore;

  private readonly available$ = emergencyAccessAvailable$(this.accountService, this.policyService);

  /** False when an organization policy blocks emergency access for the active account. */
  readonly available = toSignal(this.available$, { initialValue: false });

  protected readonly canAccessPremium = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account == null
          ? of(false)
          : this.billingAccountProfileStateService.hasPremiumFromAnySource$(account.id),
      ),
    ),
    { initialValue: false },
  );

  protected readonly organizationOwner = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account == null ? of([]) : this.organizationService.organizations$(account.id),
      ),
      map((organizations) => organizations.some((o) => o.isOwner)),
    ),
    { initialValue: false },
  );

  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  private readonly contacts = signal<GranteeEmergencyAccess[]>([]);
  private readonly actionInProgress = signal(false);

  protected readonly rows = computed(() =>
    this.contacts().map((contact) => ({
      contact,
      displayName: this.userNamePipe.transform(contact),
      statusBadge: trustedContactStatusBadge(contact.status),
      accessLevelKey: accessLevelKey(contact.type),
      canResend: contact.status === EmergencyAccessStatusType.Invited,
      canConfirm: contact.status === EmergencyAccessStatusType.Accepted,
      canApprove: contact.status === EmergencyAccessStatusType.RecoveryInitiated,
      canReject:
        contact.status === EmergencyAccessStatusType.RecoveryInitiated ||
        contact.status === EmergencyAccessStatusType.RecoveryApproved,
    })),
  );

  async ngOnInit() {
    if (await firstValueFrom(this.available$)) {
      await this.load();
    }
  }

  protected readonly reload = async () => {
    await this.load();
  };

  protected readonly invite = async () => {
    if (!this.canAccessPremium()) {
      return;
    }
    await this.edit(null);
  };

  protected async edit(contact: GranteeEmergencyAccess | null) {
    const dialogRef = EmergencyAccessAddEditComponent.open(this.dialogService, {
      data: {
        name: contact == null ? null : this.userNamePipe.transform(contact),
        emergencyAccessId: contact?.id ?? null,
        readOnly: !this.canAccessPremium(),
        simplified: true,
      },
    });

    const result = await lastValueFrom(dialogRef.closed);
    if (result === EmergencyAccessAddEditDialogResult.Saved) {
      await this.load();
    } else if (result === EmergencyAccessAddEditDialogResult.Deleted && contact != null) {
      await this.remove(contact);
    }
  }

  protected async reinvite(contact: GranteeEmergencyAccess) {
    await this.runExclusive(async () => {
      await this.emergencyAccessService.reinvite(contact.id);
      this.toastService.showToast({
        variant: "success",
        title: null,
        message: this.i18nService.t("hasBeenReinvited", contact.email),
      });
    });
  }

  protected async confirm(contact: GranteeEmergencyAccess) {
    await this.runExclusive(async () => {
      const publicKeyResponse = await this.apiService.getUserPublicKey(contact.granteeId);
      const publicKey = Utils.fromB64ToArray(publicKeyResponse.publicKey);

      const autoConfirm = await firstValueFrom(
        this.organizationManagementPreferencesService.autoConfirmFingerPrints.state$,
      );
      if (!autoConfirm) {
        const dialogRef = EmergencyAccessConfirmComponent.open(this.dialogService, {
          data: {
            name: this.userNamePipe.transform(contact),
            emergencyAccessId: contact.id,
            userId: contact.granteeId,
            publicKey,
          },
        });
        const result = await lastValueFrom(dialogRef.closed);
        if (result !== EmergencyAccessConfirmDialogResult.Confirmed) {
          return;
        }
      }

      const activeUserId = await firstValueFrom(getUserId(this.accountService.activeAccount$));
      await this.emergencyAccessService.confirm(
        contact.id,
        contact.granteeId,
        publicKey,
        activeUserId,
      );
      this.setStatus(contact, EmergencyAccessStatusType.Confirmed);
      this.toastService.showToast({
        variant: "success",
        title: null,
        message: this.i18nService.t("hasBeenConfirmed", this.userNamePipe.transform(contact)),
      });
    });
  }

  protected async approve(contact: GranteeEmergencyAccess) {
    const displayName = this.userNamePipe.transform(contact);
    const type = this.i18nService.t(
      contact.type === EmergencyAccessType.View ? "view" : "takeover",
    );
    const confirmed = await this.dialogService.openSimpleDialog({
      title: displayName,
      content: { key: "approveAccessConfirmation", placeholders: [displayName, type] },
      acceptButtonText: { key: "approve" },
      type: "warning",
    });
    if (!confirmed) {
      return;
    }

    await this.runExclusive(async () => {
      await this.emergencyAccessService.approve(contact.id);
      this.setStatus(contact, EmergencyAccessStatusType.RecoveryApproved);
      this.toastService.showToast({
        variant: "success",
        title: null,
        message: this.i18nService.t("emergencyApproved", displayName),
      });
    });
  }

  protected async reject(contact: GranteeEmergencyAccess) {
    await this.runExclusive(async () => {
      await this.emergencyAccessService.reject(contact.id);
      this.setStatus(contact, EmergencyAccessStatusType.Confirmed);
      this.toastService.showToast({
        variant: "success",
        title: null,
        message: this.i18nService.t("emergencyRejected", this.userNamePipe.transform(contact)),
      });
    });
  }

  protected async remove(contact: GranteeEmergencyAccess) {
    const displayName = this.userNamePipe.transform(contact);
    const confirmed = await this.dialogService.openSimpleDialog({
      title: displayName,
      content: { key: "removeUserConfirmation" },
      type: "warning",
    });
    if (!confirmed) {
      return;
    }

    await this.runExclusive(async () => {
      await this.emergencyAccessService.delete(contact.id);
      this.contacts.update((list) => list.filter((c) => c.id !== contact.id));
      this.toastService.showToast({
        variant: "success",
        title: null,
        message: this.i18nService.t("removedUserId", displayName),
      });
    });
  }

  private async load() {
    this.loading.set(true);
    try {
      this.contacts.set(await this.emergencyAccessService.getEmergencyAccessTrusted());
      this.loadFailed.set(false);
    } catch (e) {
      this.logService.error(e);
      this.loadFailed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private setStatus(contact: GranteeEmergencyAccess, status: EmergencyAccessStatusType) {
    this.contacts.update((list) =>
      list.map((c) => (c.id === contact.id ? new GranteeEmergencyAccess({ ...c, status }) : c)),
    );
  }

  /** Runs one server action at a time and surfaces server errors instead of failing silently. */
  private async runExclusive(action: () => Promise<void>) {
    if (this.actionInProgress()) {
      return;
    }
    this.actionInProgress.set(true);
    try {
      await action();
    } catch (e) {
      this.validationService.showError(e);
    } finally {
      this.actionInProgress.set(false);
    }
  }
}
