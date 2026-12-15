import { CommonModule } from "@angular/common";
import { Component, computed, DestroyRef, inject } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router } from "@angular/router";
import { firstValueFrom, lastValueFrom, map, Observable, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  BadgeModule,
  DialogService,
  LinkModule,
  SectionComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { PricingCardComponent } from "@bitwarden/pricing";
import { I18nPipe } from "@bitwarden/ui-common";
import { Vfo1I18nPipe, Vfo1TerminologyService } from "@bitwarden/vault";

import { UpdateLicenseDialogComponent } from "../../shared/update-license-dialog.component";
import { UpdateLicenseDialogResult } from "../../shared/update-license-types";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "./self-hosted-premium.component.html",
  standalone: true,
  imports: [
    CommonModule,
    SectionComponent,
    BadgeModule,
    TypographyModule,
    LinkModule,
    I18nPipe,
    PricingCardComponent,
    Vfo1I18nPipe,
  ],
})
export class SelfHostedPremiumComponent {
  protected cloudPremiumPageUrl$ = this.environmentService.cloudWebVaultUrl$.pipe(
    map((url) => `${url}/#/settings/subscription/premium`),
  );

  protected cloudFamiliesPageUrl$ = this.environmentService.cloudWebVaultUrl$.pipe(
    map((url) => `${url}/#/settings/subscription/premium`),
  );

  protected hasPremiumFromAnyOrganization$: Observable<boolean> =
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account
          ? this.billingAccountProfileStateService.hasPremiumFromAnyOrganization$(account.id)
          : of(false),
      ),
    );

  protected hasPremiumPersonally$: Observable<boolean> = this.accountService.activeAccount$.pipe(
    switchMap((account) =>
      account
        ? this.billingAccountProfileStateService.hasPremiumPersonally$(account.id)
        : of(false),
    ),
  );

  protected shouldShowUpgradeView$: Observable<boolean> = this.hasPremiumPersonally$.pipe(
    map((hasPremium) => !hasPremium),
  );

  private readonly configService = inject(ConfigService);
  protected readonly featureBasedUpgradePaths = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PM42214_FeatureBasedUpgradePaths),
    { initialValue: false },
  );

  protected readonly premiumFeatures = computed(() =>
    this.featureBasedUpgradePaths()
      ? [
          this.i18nService.t("builtInVerificationCodes"),
          this.i18nService.t("reportsOnRiskyPasswords"),
          this.i18nService.t("secureFileStorageAndSharing"),
          this.i18nService.t("trustedEmergencyContacts"),
          this.i18nService.t("prioritySupport247"),
        ]
      : [
          this.i18nService.t("builtInAuthenticator"),
          this.i18nService.t("secureFileStorage"),
          this.i18nService.t("emergencyAccess"),
          this.i18nService.t("breachMonitoring"),
          this.i18nService.t("andMoreFeatures"),
        ],
  );

  protected readonly familiesFeatures = computed(() =>
    this.featureBasedUpgradePaths()
      ? [
          this.i18nService.t("premiumAccountsV2"),
          this.i18nService.t("familiesUnlimitedSharingWithMembers"),
          this.i18nService.t(
            this.vfo1TerminologyService.enabled()
              ? "unlimitedSharedFolders"
              : "familiesUnlimitedCollections",
          ),
          this.i18nService.t("familiesSharedStorage"),
        ]
      : [
          this.i18nService.t("premiumAccounts"),
          this.i18nService.t("familiesUnlimitedSharing"),
          this.i18nService.t(
            this.vfo1TerminologyService.enabled()
              ? "familiesUnlimitedSharedFolders"
              : "familiesUnlimitedCollections",
          ),
          this.i18nService.t("familiesSharedStorage"),
        ],
  );

  private destroyRef = inject(DestroyRef);

  constructor(
    private accountService: AccountService,
    private activatedRoute: ActivatedRoute,
    private billingAccountProfileStateService: BillingAccountProfileStateService,
    private dialogService: DialogService,
    private environmentService: EnvironmentService,
    private i18nService: I18nService,
    private router: Router,
    private toastService: ToastService,
    private vfo1TerminologyService: Vfo1TerminologyService,
  ) {
    // Redirect premium users to subscription page
    this.hasPremiumPersonally$
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        switchMap((hasPremiumPersonally) => {
          if (hasPremiumPersonally) {
            return this.navigateToSubscription();
          }
          return of(true);
        }),
      )
      .subscribe();
  }

  protected openUploadLicenseDialog = async () => {
    const dialogRef = UpdateLicenseDialogComponent.open(this.dialogService);
    const result = await lastValueFrom(dialogRef.closed);
    if (result === UpdateLicenseDialogResult.Updated) {
      this.toastService.showToast({
        variant: "success",
        title: "",
        message: this.i18nService.t(
          this.featureBasedUpgradePaths() ? "upgradedToPremium" : "premiumUpdated",
        ),
      });
      await this.navigateToSubscription();
    }
  };

  protected navigateToSubscription = async (): Promise<boolean> =>
    this.router.navigate(["../user-subscription"], { relativeTo: this.activatedRoute });

  protected onPremiumUpgradeClick = async () => {
    const url = await firstValueFrom(this.cloudPremiumPageUrl$);
    if (!url) {
      this.toastService.showToast({
        variant: "error",
        title: "",
        message: this.i18nService.t("cloudUrlNotConfigured"),
      });
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  protected onFamiliesUpgradeClick = async () => {
    const url = await firstValueFrom(this.cloudFamiliesPageUrl$);
    if (!url) {
      this.toastService.showToast({
        variant: "error",
        title: "",
        message: this.i18nService.t("cloudUrlNotConfigured"),
      });
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };
}
