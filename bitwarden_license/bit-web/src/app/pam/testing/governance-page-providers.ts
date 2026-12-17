import { WritableSignal, signal } from "@angular/core";
import { ActivatedRoute, convertToParamMap, provideRouter } from "@angular/router";
import { BehaviorSubject, of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import type { GovernanceSnapshot } from "../governance/governance";
import { GovernanceService } from "../governance/governance.service";

export type TestOrganization = {
  id: string;
  canManageAccessRules: boolean;
  canViewAllCollections: boolean;
};

/**
 * Providers every Access coverage spec needs: a stub service over the given signals, the org the
 * links read, the route chain carrying the org id, and an echo i18n service.
 */
export function governancePageProviders(options: {
  snapshot: WritableSignal<GovernanceSnapshot | null>;
  organization: TestOrganization;
  load?: jest.Mock;
  detailLoading?: WritableSignal<boolean>;
  loadFailed?: WritableSignal<boolean>;
  /** The query string the page was opened with, such as a preselected filter. */
  queryParams?: Record<string, string>;
}) {
  return [
    provideRouter([]),
    {
      provide: ActivatedRoute,
      useValue: {
        pathFromRoot: [{ snapshot: { paramMap: convertToParamMap({ organizationId: "org-1" }) } }],
        snapshot: { queryParamMap: convertToParamMap(options.queryParams ?? {}) },
        firstChild: null as null,
        fragment: of(null),
      },
    },
    {
      provide: GovernanceService,
      useValue: {
        snapshot: options.snapshot,
        load: options.load ?? jest.fn().mockResolvedValue(undefined),
        detailLoading: options.detailLoading ?? signal(false),
        loadFailed: options.loadFailed ?? signal(false),
      },
    },
    {
      provide: OrganizationService,
      useValue: { organizations$: () => of([options.organization]) },
    },
    {
      provide: AccountService,
      useValue: { activeAccount$: new BehaviorSubject({ id: "user-1" }) },
    },
    {
      // Read by the VFO1 terminology service.
      provide: ConfigService,
      useValue: { getFeatureFlag$: () => of(true) },
    },
    {
      provide: I18nService,
      useValue: { t: (key: string, ...args: string[]) => [key, ...args].join(" ") },
    },
  ];
}

export const allowedOrganization = (): TestOrganization => ({
  id: "org-1",
  canManageAccessRules: true,
  canViewAllCollections: true,
});
