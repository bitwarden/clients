import { LOCALE_ID, NgModule, inject } from "@angular/core";
import { RouterModule, Routes } from "@angular/router";
import { map } from "rxjs";

import { OrganizationUserApiService } from "@bitwarden/admin-console/common";
import { safeProvider } from "@bitwarden/angular/platform/utils/safe-provider";
import { LOCALES_DIRECTORY } from "@bitwarden/angular/services/injection-tokens";
import { componentRouteSwap } from "@bitwarden/angular/utils/component-route-swap";
import {
  AccessIntelligenceApiService,
  AccessIntelligenceDataService,
  AccessReportEncryptionService,
  CipherHealthService,
  DefaultAccessIntelligenceApiService,
  DefaultAccessIntelligenceDataService,
  DefaultCipherHealthService,
  DefaultDrawerStateService,
  DefaultMemberCipherMappingService,
  DefaultReportGenerationService,
  DrawerStateService,
  FileReportPersistenceService,
  LegacyRiskInsightsEncryptionService,
  MemberCipherMappingService,
  ReportGenerationService,
  ReportPersistenceService,
} from "@bitwarden/bit-common/dirt/access-intelligence/services";
import { CriticalAppsService } from "@bitwarden/bit-common/dirt/reports/risk-insights";
import {
  AllActivitiesService,
  CriticalAppsApiService,
  MemberCipherDetailsApiService,
  PasswordHealthService,
  RiskInsightsApiService,
  RiskInsightsDataService,
  RiskInsightsReportService,
  SecurityTasksApiService,
} from "@bitwarden/bit-common/dirt/reports/risk-insights/services";
import { RiskInsightsOrchestratorService } from "@bitwarden/bit-common/dirt/reports/risk-insights/services/domain/risk-insights-orchestrator.service";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import {
  OrganizationService,
  canAccessAccessIntelligence,
} from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService as AccountServiceAbstraction } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { FileUploadService } from "@bitwarden/common/platform/abstractions/file-upload/file-upload.service";
import { I18nService as I18nServiceAbstraction } from "@bitwarden/common/platform/abstractions/i18n.service";
import { GlobalStateProvider } from "@bitwarden/common/platform/state";
import { PasswordStrengthServiceAbstraction } from "@bitwarden/common/tools/password-strength/password-strength.service.abstraction";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { DialogService } from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, KeyGenerationService } from "@bitwarden/legacy-crypto";
import { LogService } from "@bitwarden/logging";
import { organizationPermissionsGuard } from "@bitwarden/web-vault/app/admin-console/organizations/guards/org-permissions.guard";

import { AdminTaskService } from "../../vault/services/abstractions/admin-task.abstraction";
import { DefaultAdminTaskService } from "../../vault/services/default-admin-task.service";

import { EnglishI18nService } from "./english-i18n.service";
import { AccessIntelligenceCoachmarkService } from "./onboarding/access-intelligence-coachmark.service";
import { RiskInsightsComponent } from "./risk-insights.component";
import { DefaultRiskOverTimeService } from "./services/default-risk-over-time.service";
import { RiskOverTimeService } from "./services/risk-over-time.service";
import { AccessIntelligenceSecurityTasksService } from "./shared/security-tasks.service";
import { AccessIntelligencePageComponent } from "./v2/access-intelligence-page/access-intelligence-page.component";
import { AccessSecurityTasksService } from "./v2/services/abstractions/access-security-tasks.service";
import { DefaultAccessSecurityTasksService } from "./v2/services/implementations/default-access-security-tasks.service";

/**
 * Access Intelligence is English only. These providers give every component, pipe, service and
 * dialog created under the route an English I18nService instead of the user's locale.
 */
const englishI18nProviders = [
  safeProvider({
    provide: I18nServiceAbstraction,
    useClass: EnglishI18nService,
    deps: [LOCALES_DIRECTORY, GlobalStateProvider],
  }),
  // The Angular date pipe formats with LOCALE_ID, which is otherwise the user's locale.
  { provide: LOCALE_ID, useValue: "en" },
  // DialogService resolves dialog content from the injector it was created in. A route-scoped
  // instance makes dialogs and drawers use the English I18nService above.
  safeProvider({ provide: DialogService, useClass: DialogService, deps: [] }),
  // Injects I18nService, so it must be created under the English instance.
  safeProvider(AccessIntelligenceCoachmarkService),
];

const v1Providers = [
  ...englishI18nProviders,
  safeProvider({
    provide: CriticalAppsApiService,
    useClass: CriticalAppsApiService,
    deps: [ApiService],
  }),
  safeProvider({
    provide: MemberCipherDetailsApiService,
    useClass: MemberCipherDetailsApiService,
    deps: [ApiService],
  }),
  safeProvider({
    provide: PasswordHealthService,
    useClass: PasswordHealthService,
    deps: [AuditService, PasswordStrengthServiceAbstraction],
  }),
  safeProvider({
    provide: LegacyRiskInsightsEncryptionService,
    deps: [KeyService, EncryptService, KeyGenerationService, LogService],
  }),
  safeProvider({
    provide: RiskInsightsReportService,
    useClass: RiskInsightsReportService,
    deps: [RiskInsightsApiService, LegacyRiskInsightsEncryptionService],
  }),
  safeProvider({
    provide: CriticalAppsService,
    useClass: CriticalAppsService,
    deps: [KeyService, EncryptService, CriticalAppsApiService],
  }),
  safeProvider({
    provide: RiskInsightsOrchestratorService,
    deps: [
      AccountServiceAbstraction,
      CipherService,
      CriticalAppsService,
      LogService,
      MemberCipherDetailsApiService,
      OrganizationService,
      PasswordHealthService,
      RiskInsightsApiService,
      RiskInsightsReportService,
      LegacyRiskInsightsEncryptionService,
    ],
  }),
  safeProvider({
    provide: RiskInsightsDataService,
    deps: [RiskInsightsOrchestratorService],
  }),
  safeProvider({
    provide: AllActivitiesService,
    useClass: AllActivitiesService,
    deps: [RiskInsightsDataService],
  }),
  safeProvider({
    provide: AccessIntelligenceSecurityTasksService,
    useClass: AccessIntelligenceSecurityTasksService,
    deps: [DefaultAdminTaskService, SecurityTasksApiService, RiskInsightsDataService],
  }),
  safeProvider({
    provide: RiskOverTimeService,
    useClass: DefaultRiskOverTimeService,
    deps: [
      RiskInsightsApiService,
      AccessReportEncryptionService,
      AccountServiceAbstraction,
      LogService,
    ],
  }),
];

const v2Providers = [
  ...englishI18nProviders,
  safeProvider({
    provide: AdminTaskService,
    useExisting: DefaultAdminTaskService,
  }),
  safeProvider({
    provide: CipherHealthService,
    useClass: DefaultCipherHealthService,
    deps: [AuditService, PasswordStrengthServiceAbstraction, ConfigService, LogService],
  }),
  safeProvider({
    provide: MemberCipherMappingService,
    useClass: DefaultMemberCipherMappingService,
    deps: [LogService],
  }),
  safeProvider({
    provide: ReportGenerationService,
    useClass: DefaultReportGenerationService,
    deps: [CipherHealthService, MemberCipherMappingService, LogService],
  }),
  safeProvider({
    provide: AccessIntelligenceApiService,
    useClass: DefaultAccessIntelligenceApiService,
    deps: [ApiService],
  }),
  safeProvider({
    provide: ReportPersistenceService,
    useClass: FileReportPersistenceService,
    deps: [
      AccessIntelligenceApiService,
      AccessReportEncryptionService,
      AccountServiceAbstraction,
      LogService,
      FileUploadService,
    ],
  }),
  safeProvider({
    provide: AccessIntelligenceDataService,
    useClass: DefaultAccessIntelligenceDataService,
    deps: [
      ApiService,
      CipherService,
      OrganizationUserApiService,
      ReportGenerationService,
      ReportPersistenceService,
      LogService,
      ConfigService,
    ],
  }),
  safeProvider({
    provide: DrawerStateService,
    useClass: DefaultDrawerStateService,
    deps: [],
  }),
  safeProvider({
    provide: AccessSecurityTasksService,
    useClass: DefaultAccessSecurityTasksService,
    deps: [AdminTaskService, SecurityTasksApiService, AccessIntelligenceDataService],
  }),
  safeProvider({
    provide: RiskOverTimeService,
    useClass: DefaultRiskOverTimeService,
    deps: [
      RiskInsightsApiService,
      AccessReportEncryptionService,
      AccountServiceAbstraction,
      LogService,
    ],
  }),
];

const sharedRouteOptions = {
  path: "",
  canActivate: [
    organizationPermissionsGuard(canAccessAccessIntelligence),
    // Messages must be loaded before the route renders.
    () =>
      inject(I18nServiceAbstraction)
        .init()
        .then(() => true),
  ],
  data: {
    titleId: "accessIntelligence",
  },
};

const canMatch$ = () =>
  inject(ConfigService)
    .getFeatureFlag$(FeatureFlag.AccessIntelligenceNewArchitecture)
    .pipe(map((flagValue) => flagValue === true));

const routes: Routes = [
  ...componentRouteSwap(
    RiskInsightsComponent,
    AccessIntelligencePageComponent,
    canMatch$,
    { ...sharedRouteOptions, providers: v1Providers },
    { ...sharedRouteOptions, providers: v2Providers },
  ),
  {
    path: "risk-insights",
    redirectTo: "",
    pathMatch: "full",
    // Backwards compatibility: redirect old "risk-insights" route to new base route
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class AccessIntelligenceRoutingModule {}
