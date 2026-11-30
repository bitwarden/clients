import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom, lastValueFrom } from "rxjs";

import {
  EmergencyAccessService,
  EmergencyAccessStatusType,
  EmergencyAccessTakeoverDialogComponent,
  EmergencyAccessTakeoverDialogResultType,
  EmergencyAccessType,
  GrantorEmergencyAccess,
} from "@bitwarden/angular/auth/emergency-access";
import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { EmergencyAccessId } from "@bitwarden/common/types/guid";
import {
  AsyncActionsModule,
  AvatarModule,
  BadgeComponent,
  ButtonModule,
  CalloutModule,
  DialogService,
  IconButtonModule,
  IconModule,
  MenuModule,
  SegmentedCardComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  accessLevelKey,
  emergencyAccessAvailable$,
  granteeStatusBadge,
} from "./emergency-access-settings.helpers";
import { SettingsEmergencyAccessVaultDialogComponent } from "./settings-emergency-access-vault-dialog.component";

/**
 * "Designated as emergency contact" card: accounts that added the active user as an emergency
 * contact. Request access, view the grantor's vault and take over the grantor's account reuse
 * the shared emergency access service and dialogs that back the web vault.
 */
@Component({
  selector: "app-settings-emergency-access-grantee",
  templateUrl: "settings-emergency-access-grantee.component.html",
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
    MenuModule,
    SegmentedCardComponent,
    TypographyModule,
  ],
})
export class SettingsEmergencyAccessGranteeComponent implements OnInit {
  private readonly emergencyAccessService = inject(EmergencyAccessService);
  private readonly accountService = inject(AccountService);
  private readonly policyService = inject(PolicyService);
  private readonly dialogService = inject(DialogService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly validationService = inject(ValidationService);
  private readonly userNamePipe = inject(UserNamePipe);

  private readonly available$ = emergencyAccessAvailable$(this.accountService, this.policyService);

  /** False when an organization policy blocks emergency access for the active account. */
  readonly available = toSignal(this.available$, { initialValue: false });

  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  private readonly grantors = signal<GrantorEmergencyAccess[]>([]);
  private readonly actionInProgress = signal(false);

  protected readonly rows = computed(() =>
    this.grantors().map((grantor) => {
      const approved = grantor.status === EmergencyAccessStatusType.RecoveryApproved;
      return {
        grantor,
        displayName: this.userNamePipe.transform(grantor),
        statusBadge: granteeStatusBadge(grantor.status),
        accessLevelKey: accessLevelKey(grantor.type),
        canRequestAccess: grantor.status === EmergencyAccessStatusType.Confirmed,
        canTakeover: approved && grantor.type === EmergencyAccessType.Takeover,
        canViewVault: approved && grantor.type === EmergencyAccessType.View,
      };
    }),
  );

  async ngOnInit() {
    if (await firstValueFrom(this.available$)) {
      await this.load();
    }
  }

  protected readonly reload = async () => {
    await this.load();
  };

  protected async requestAccess(grantor: GrantorEmergencyAccess) {
    const displayName = this.userNamePipe.transform(grantor);
    const confirmed = await this.dialogService.openSimpleDialog({
      title: displayName,
      content: {
        key: "requestAccessConfirmation",
        placeholders: [grantor.waitTimeDays.toString()],
      },
      acceptButtonText: { key: "requestAccess" },
      type: "warning",
    });
    if (!confirmed) {
      return;
    }

    await this.runExclusive(async () => {
      await this.emergencyAccessService.requestAccess(grantor.id);
      this.setStatus(grantor, EmergencyAccessStatusType.RecoveryInitiated);
      this.toastService.showToast({
        variant: "success",
        title: null,
        message: this.i18nService.t("requestSent", displayName),
      });
    });
  }

  protected async takeover(grantor: GrantorEmergencyAccess) {
    if (!grantor?.email || !grantor.id) {
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("errorOccurred"),
        message: this.i18nService.t("grantorDetailsNotFound"),
      });
      this.logService.error("Grantor details not found when attempting emergency access takeover");
      return;
    }

    const grantorName = this.userNamePipe.transform(grantor);
    const dialogRef = EmergencyAccessTakeoverDialogComponent.open(this.dialogService, {
      data: {
        grantorName,
        grantorEmail: grantor.email,
        emergencyAccessId: grantor.id,
      },
    });
    const result = await lastValueFrom(dialogRef.closed);
    if (result === EmergencyAccessTakeoverDialogResultType.Done) {
      this.toastService.showToast({
        variant: "success",
        title: "",
        message: this.i18nService.t("passwordResetFor", grantorName),
      });
    }
  }

  protected viewVault(grantor: GrantorEmergencyAccess) {
    SettingsEmergencyAccessVaultDialogComponent.open(this.dialogService, {
      emergencyAccessId: grantor.id as EmergencyAccessId,
      grantorName: this.userNamePipe.transform(grantor),
    });
  }

  protected async remove(grantor: GrantorEmergencyAccess) {
    const displayName = this.userNamePipe.transform(grantor);
    const confirmed = await this.dialogService.openSimpleDialog({
      title: displayName,
      content: { key: "removeUserConfirmation" },
      type: "warning",
    });
    if (!confirmed) {
      return;
    }

    await this.runExclusive(async () => {
      await this.emergencyAccessService.delete(grantor.id);
      this.grantors.update((list) => list.filter((g) => g.id !== grantor.id));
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
      this.grantors.set(await this.emergencyAccessService.getEmergencyAccessGranted());
      this.loadFailed.set(false);
    } catch (e) {
      this.logService.error(e);
      this.loadFailed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private setStatus(grantor: GrantorEmergencyAccess, status: EmergencyAccessStatusType) {
    this.grantors.update((list) =>
      list.map((g) => (g.id === grantor.id ? new GrantorEmergencyAccess({ ...g, status }) : g)),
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
