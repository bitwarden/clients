// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
// FIXME(https://bitwarden.atlassian.net/browse/CL-1062): `OnPush` components should not use mutable properties
/* eslint-disable @bitwarden/components/enforce-readonly-angular-properties */
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { combineLatest, from, map, switchMap, take } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";

import { WebPremiumUpgradeNudgeService } from "../../../billing/services/web-premium-upgrade-nudge.service";
import { reports, ReportType } from "../reports";
import { ReportEntry, ReportVariant } from "../shared";

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: "app-reports-home",
  templateUrl: "reports-home.component.html",
  standalone: false,
})
export class ReportsHomeComponent {
  protected readonly webPremiumUpgradeNudgeService = inject(WebPremiumUpgradeNudgeService);
  private readonly featureBasedUpgradePaths$ = this.configService.getFeatureFlag$(
    FeatureFlag.PM42214_FeatureBasedUpgradePaths,
  );
  protected readonly featureBasedUpgradePaths = toSignal(this.featureBasedUpgradePaths$, {
    initialValue: false,
  });
  readonly reports = toSignal(
    this.featureBasedUpgradePaths$.pipe(
      switchMap((featureBasedUpgradePaths) => {
        const userHasPremium$ = this.accountService.activeAccount$.pipe(
          take(1),
          switchMap((account) =>
            this.billingAccountProfileStateService.hasPremiumFromAnySource$(account.id),
          ),
        );
        return combineLatest([
          featureBasedUpgradePaths ? userHasPremium$ : userHasPremium$.pipe(take(1)),
          from(this.configService.getFeatureFlag(FeatureFlag.PasskeyLoginReport)),
        ]);
      }),
      map(([userHasPremium, passkeyReportEnabled]) =>
        this.buildReports(userHasPremium, passkeyReportEnabled),
      ),
    ),
    { initialValue: [] },
  );

  constructor(
    private billingAccountProfileStateService: BillingAccountProfileStateService,
    private accountService: AccountService,
    private configService: ConfigService,
  ) {}

  private buildReports(userHasPremium: boolean, passkeyReportEnabled: boolean): ReportEntry[] {
    const reportRequiresPremium = userHasPremium
      ? ReportVariant.Enabled
      : ReportVariant.RequiresPremium;

    const reportEntries: ReportEntry[] = [
      {
        ...reports[ReportType.ExposedPasswords],
        variant: reportRequiresPremium,
      },
      {
        ...reports[ReportType.ReusedPasswords],
        variant: reportRequiresPremium,
      },
      {
        ...reports[ReportType.WeakPasswords],
        variant: reportRequiresPremium,
      },
      {
        ...reports[ReportType.UnsecuredWebsites],
        variant: reportRequiresPremium,
      },
      {
        ...reports[ReportType.Inactive2fa],
        variant: reportRequiresPremium,
      },
      {
        ...reports[ReportType.DataBreach],
        variant: ReportVariant.Enabled,
      },
    ];

    if (passkeyReportEnabled) {
      reportEntries.push({
        ...reports[ReportType.PasskeyLogin],
        variant: reportRequiresPremium,
      });
    }

    return reportEntries;
  }
}
