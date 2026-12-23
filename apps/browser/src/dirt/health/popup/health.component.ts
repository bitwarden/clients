import { Component, ChangeDetectionStrategy, computed, inject, effect } from "@angular/core";
import { takeUntilDestroyed, toObservable, toSignal } from "@angular/core/rxjs-interop";
import { combineLatest, filter, map, of, switchMap, take } from "rxjs";

import { PremiumUpgradeDialogComponent } from "@bitwarden/angular/billing/components";
import { PremiumTrialChipComponent } from "@bitwarden/browser/billing/popup/premium-trial/premium-trial-chip.component";
import { PremiumTrialFeatureTileComponent } from "@bitwarden/browser/billing/popup/premium-trial/premium-trial-feature-tile.component";
import { PremiumTrialIncludedLabelComponent } from "@bitwarden/browser/billing/popup/premium-trial/premium-trial-included-label.component";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import {
  PremiumUpgradeNudgeOptions,
  PremiumUpgradeNudgeService,
} from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import {
  VAULT_HEALTH_REPORT_IDLE,
  VaultHealthReportStatus,
} from "@bitwarden/common/dirt/vault-health/models";
import { VaultHealthReportService } from "@bitwarden/common/dirt/vault-health/services";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { UserId } from "@bitwarden/common/types/guid";
import { filterOutNullish } from "@bitwarden/common/vault/utils/observable-utilities";
import { DialogService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { CurrentAccountComponent } from "../../../auth/popup/account-switching/current-account.component";
import { PopOutComponent } from "../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../platform/popup/layout/popup-page.component";

import { HealthIntroComponent } from "./components/health-intro/health-intro.component";
import { HealthOverviewComponent } from "./components/health-overview/health-overview.component";
import { HealthScanErrorComponent } from "./components/health-scan-error/health-scan-error.component";
import { HealthScanningComponent } from "./components/health-scanning/health-scanning.component";
import { HealthAccessService } from "./services/health-access.service";
import { HealthScanService } from "./services/health-scan.service";

/** The i18n key naming Health, for the upgrade-processing surface shown after checkout. */
const HEALTH_CHECKOUT_FEATURE_NAME_KEY = "healthFeatureName";

/** The upgrade nudge shown once over a free user's first Health report. */
const HEALTH_UPGRADE_NUDGE_OPTIONS: PremiumUpgradeNudgeOptions = {
  titleKey: "healthUpgradeTitle",
  descriptionKey: "healthUpgradeDescription",
  checkoutFeatureNameKey: HEALTH_CHECKOUT_FEATURE_NAME_KEY,
  closeOnBackdropClick: true,
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: "health",
  templateUrl: "./health.component.html",
  imports: [
    PopupPageComponent,
    PopupHeaderComponent,
    PopOutComponent,
    PremiumTrialChipComponent,
    PremiumTrialFeatureTileComponent,
    PremiumTrialIncludedLabelComponent,
    CurrentAccountComponent,
    I18nPipe,
    HealthIntroComponent,
    HealthOverviewComponent,
    HealthScanningComponent,
    HealthScanErrorComponent,
  ],
})
export class HealthComponent {
  readonly accountService = inject(AccountService);
  readonly healthAccessService = inject(HealthAccessService);
  private readonly vaultHealthReportService = inject(VaultHealthReportService);
  private readonly healthScanService = inject(HealthScanService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly configService = inject(ConfigService);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);
  private readonly logService = inject(LogService);

  /** Whether feature-based upgrade paths are on, replacing the generic upgrade dialog. */
  private readonly upgradePathsEnabled = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PM42214_FeatureBasedUpgradePaths),
    { initialValue: false },
  );

  readonly userId = toSignal(
    this.accountService.activeAccount$.pipe(map((account) => account?.id)),
  );
  readonly hasHealthBeenOpened = toSignal(
    toObservable(this.userId).pipe(
      switchMap((userId) =>
        userId ? this.healthAccessService.healthHasBeenOpened$(userId) : of(false),
      ),
    ),
    { initialValue: false },
  );
  readonly hasRunHealthScan = toSignal(
    toObservable(this.userId).pipe(
      switchMap((userId) =>
        userId ? this.healthAccessService.hasRunHealthScan$(userId) : of(false),
      ),
    ),
    { initialValue: false },
  );

  /**
   * Whether Health details are locked behind Premium. Starts locked so a free
   * user never briefly sees navigable categories before the check resolves.
   */
  protected readonly locked = toSignal(
    toObservable(this.userId).pipe(
      switchMap((userId) =>
        userId
          ? this.billingAccountProfileStateService
              .hasPremiumFromAnySource$(userId)
              .pipe(map((hasPremium) => !hasPremium))
          : of(true),
      ),
    ),
    { initialValue: true },
  );

  /** The latest report for the active user and where its generation got to. */
  private readonly scanState = toSignal(
    toObservable(this.userId).pipe(
      switchMap((userId) =>
        userId
          ? this.vaultHealthReportService.getVaultHealthReport$(userId)
          : of(VAULT_HEALTH_REPORT_IDLE),
      ),
    ),
    { initialValue: VAULT_HEALTH_REPORT_IDLE },
  );

  /** Set when fetching the ciphers to scan fails, which never reaches the report service. */
  private readonly pipelineFailed = toSignal(
    toObservable(this.userId).pipe(
      switchMap((userId) => (userId ? this.healthScanService.pipelineFailed$(userId) : of(false))),
    ),
    { initialValue: false },
  );

  /** True while a scan is running, according to the service's published status. */
  protected readonly loading = computed(
    () => this.scanState().status === VaultHealthReportStatus.Loading,
  );

  /** True when the scan did not complete: the service published an error, or the ciphers fetch failed. */
  protected readonly scanFailed = computed(
    () => this.scanState().status === VaultHealthReportStatus.Error || this.pipelineFailed(),
  );

  /** The completed report, or null while generating or after a failure. */
  protected readonly report = computed(() => {
    const state = this.scanState();
    return state.status === VaultHealthReportStatus.Success ? state.report : null;
  });

  constructor() {
    // Subscribed for the side effect; the report is read through scanState above.
    toObservable(this.userId)
      .pipe(
        filterOutNullish(),
        switchMap((userId) =>
          this.healthAccessService.hasRunHealthScan$(userId).pipe(
            // First visit waits for the intro's "Scan my vault"; later visits are
            // already true. take(1) keeps it to one automatic trigger per load.
            filter(Boolean),
            take(1),
            switchMap(() => this.healthScanService.keepReportCurrent$(userId)),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();

    // Shows the upgrade nudge once, over a free user's first completed report, including a user
    // whose Premium has lapsed. The nudge service skips Premium users itself.
    toObservable(this.userId)
      .pipe(
        filterOutNullish(),
        switchMap((userId) =>
          combineLatest([
            this.configService.getFeatureFlag$(FeatureFlag.PM42214_FeatureBasedUpgradePaths),
            this.healthAccessService.upgradeNudgeShown$(userId),
            this.vaultHealthReportService.getVaultHealthReport$(userId),
          ]).pipe(
            filter(
              ([upgradePathsEnabled, nudgeShown, scanState]) =>
                upgradePathsEnabled &&
                !nudgeShown &&
                scanState.status === VaultHealthReportStatus.Success,
            ),
            take(1),
            switchMap(() => this.showUpgradeNudge(userId)),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();

    effect(async () => {
      const userId = this.userId();
      if (!userId) {
        return;
      }

      // mark state indicating the User has opened the Health tab
      if (!this.hasHealthBeenOpened()) {
        await this.healthAccessService.setHealthHasBeenOpened(userId);
      }
    });
  }

  /** Sends a free user into the premium upgrade flow from the Health Overview. */
  protected readonly handleUpgrade = async () => {
    if (!this.upgradePathsEnabled()) {
      PremiumUpgradeDialogComponent.open(this.dialogService);
      return;
    }

    try {
      // Straight to checkout: the locked report already explains what upgrading unlocks.
      await this.premiumUpgradeNudgeService.openPremiumCheckout(HEALTH_CHECKOUT_FEATURE_NAME_KEY);
    } catch (error: unknown) {
      this.logService.error("Failed to start the Premium upgrade from Health", error);
    }
  };

  private async showUpgradeNudge(userId: UserId): Promise<void> {
    try {
      const hasPremium = await this.premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge(
        HEALTH_UPGRADE_NUDGE_OPTIONS,
      );
      // Recorded only once the nudge has actually opened, so a Premium user who lapses later
      // still gets it. Recorded on open rather than on close: "Upgrade to Premium" opens checkout
      // in a new tab, which closes the popup without the nudge reporting that it closed.
      if (!hasPremium) {
        await this.healthAccessService.setUpgradeNudgeShown(userId);
      }
    } catch (error: unknown) {
      this.logService.error("Failed to show the Health upgrade nudge", error);
    }
  }

  readonly handleHealthScan = async () => {
    const userId = this.userId();
    if (!userId) {
      return;
    }

    // mark state indicating the User has run a Health scan (i.e. completed the introduction CTA)
    await this.healthAccessService.setHasRunHealthScan(userId);
  };

  protected readonly handleRetry = () => {
    const userId = this.userId();
    if (!userId) {
      return;
    }

    this.healthScanService.retryScan(userId);
  };
}
