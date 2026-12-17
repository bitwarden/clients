import { NgModule } from "@angular/core";
import { RouterModule, Routes } from "@angular/router";

import { canAccessFeature } from "@bitwarden/angular/platform/guard/feature-flag.guard";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { organizationPermissionsGuard } from "@bitwarden/web-vault/app/admin-console/organizations/guards/org-permissions.guard";
import { organizationRedirectGuard } from "@bitwarden/web-vault/app/admin-console/organizations/guards/org-redirect.guard";

import { AccessAuditComponent } from "./access-audit/access-audit.component";
import { AccessNameResolverService } from "./access-requests/access-name-resolver.service";
import { AccessRuleEditComponent } from "./access-rules/access-rule-edit/access-rule-edit.component";
import { AccessRulesComponent } from "./access-rules/access-rules.component";
import { governanceAccess } from "./governance/governance-access";
import { GovernanceBypassingItemsReportComponent } from "./governance/governance-bypassing-items-report.component";
import { GovernanceService } from "./governance/governance.service";
import { pamLandingRoute } from "./pam-landing-route";
import { unsavedChangesDialogGuard } from "./unsaved-changes.guard";

const routes: Routes = [
  {
    path: "",
    canActivate: [canAccessFeature(FeatureFlag.Pam)],
    children: [
      {
        path: "",
        pathMatch: "full",
        canActivate: [organizationRedirectGuard(pamLandingRoute)],
        // Required to make the auto redirect work, as on the organization route itself.
        children: [],
      },
      {
        // A literal path, so it needs no ordering against the parameterized ones below.
        path: "access-coverage",
        canActivate: [
          canAccessFeature(FeatureFlag.PamGovernance),
          organizationPermissionsGuard(governanceAccess),
        ],
        component: GovernanceBypassingItemsReportComponent,
        providers: [GovernanceService, AccessNameResolverService],
        data: { titleId: "pamGovernanceAccessCoverage" },
      },
      {
        path: "audit",
        canActivate: [
          organizationPermissionsGuard(
            (org) => org.usePam && org.canAccessEventLogs && !org.isProviderUser,
          ),
        ],
        component: AccessAuditComponent,
        // Route-provided, as on the access requests shell; resolves names from local vault state.
        providers: [AccessNameResolverService],
        data: { titleId: "pamAuditLog" },
      },
      {
        path: "rotation",
        canActivate: [
          canAccessFeature(FeatureFlag.PamAccessConnector),
          organizationPermissionsGuard((org) => org.canManageRotation),
        ],
        data: { titleId: "pamRotation" },
        loadChildren: () => import("./rotation/rotation.routes").then((m) => m.rotationRoutes),
      },
      {
        path: "access-rules",
        canActivate: [organizationPermissionsGuard((org) => org.canManageAccessRules)],
        children: [
          {
            path: "",
            component: AccessRulesComponent,
            data: { titleId: "pamAccessRules" },
          },
          // List "new" before ":accessRuleId" so the literal path wins.
          {
            path: "new",
            component: AccessRuleEditComponent,
            canDeactivate: [unsavedChangesDialogGuard],
            data: { titleId: "pamAccessRuleCreateTitle" },
          },
          {
            path: ":accessRuleId",
            component: AccessRuleEditComponent,
            canDeactivate: [unsavedChangesDialogGuard],
            data: { titleId: "pamAccessRuleEditTitle" },
          },
        ],
      },
    ],
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class PamRoutingModule {}
