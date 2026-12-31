import { Component, inject } from "@angular/core";
import { ActivatedRoute, NavigationEnd, Router, RouterModule } from "@angular/router";
import { filter, map, startWith, firstValueFrom, switchMap } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { getById } from "@bitwarden/common/platform/misc";

import {
  ReportVariant,
  reports,
  ReportType,
  ReportEntry,
  ReportsSharedModule,
  canAccessOrgPasskeyReport,
} from "../../../dirt/reports";
import { HeaderModule } from "../../../layouts/header/header.module";
import { SharedModule } from "../../../shared/shared.module";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-org-reports-home",
  templateUrl: "reports-home.component.html",
  imports: [SharedModule, ReportsSharedModule, HeaderModule, RouterModule],
})
export class ReportsHomeComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly organizationService = inject(OrganizationService);
  private readonly accountService = inject(AccountService);
  private readonly router = inject(Router);
  private readonly configService = inject(ConfigService);

  protected readonly homepage$ = this.router.events.pipe(
    filter((event) => event instanceof NavigationEnd),
    map((event) => this.isReportsHomepageRouteUrl((event as NavigationEnd).urlAfterRedirects)),
    startWith(this.isReportsHomepageRouteUrl(this.router.url)),
  );

  private readonly organizations$ = this.accountService.activeAccount$.pipe(
    getUserId,
    switchMap((userId) => this.organizationService.organizations$(userId)),
  );

  protected readonly reports$ = this.route.params.pipe(
    switchMap((params) => this.organizations$.pipe(getById(params.organizationId))),
    switchMap((org) => this.buildReports(org?.productTierType)),
  );

  private async buildReports(productType: ProductTierType | undefined): Promise<ReportEntry[]> {
    const reportRequiresUpgrade =
      productType == ProductTierType.Free ? ReportVariant.RequiresUpgrade : ReportVariant.Enabled;

    const reportsArray = [
      {
        ...reports[ReportType.ExposedPasswords],
        variant: reportRequiresUpgrade,
      },
      {
        ...reports[ReportType.ReusedPasswords],
        variant: reportRequiresUpgrade,
      },
      {
        ...reports[ReportType.WeakPasswords],
        variant: reportRequiresUpgrade,
      },
      {
        ...reports[ReportType.UnsecuredWebsites],
        variant: reportRequiresUpgrade,
      },
      {
        ...reports[ReportType.Inactive2fa],
        variant: reportRequiresUpgrade,
      },
      {
        ...reports[ReportType.MemberAccessReport],
        variant:
          productType == ProductTierType.Enterprise
            ? ReportVariant.Enabled
            : ReportVariant.RequiresEnterprise,
      },
    ];

    const [baseEnabled, organizationsEnabled] = await Promise.all([
      firstValueFrom(this.configService.getFeatureFlag$(FeatureFlag.PasskeyLoginReport)),
      firstValueFrom(
        this.configService.getFeatureFlag$(FeatureFlag.PasskeyLoginReportOrganizations),
      ),
    ]);

    if (canAccessOrgPasskeyReport(productType, baseEnabled, organizationsEnabled)) {
      reportsArray.push({
        ...reports[ReportType.PasskeyLogin],
        variant: reportRequiresUpgrade,
      });
    }

    return reportsArray;
  }

  private isReportsHomepageRouteUrl(url: string): boolean {
    return url.endsWith("/reports");
  }
}
