import { TestBed } from "@angular/core/testing";
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  convertToParamMap,
  Route,
  Router,
  RouterStateSnapshot,
  ROUTES,
  UrlTree,
} from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationUserType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { buildTestOrganization, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { ToastService } from "@bitwarden/components";

import { PamRoutingModule } from "./pam-routing.module";

const userId = "user-id" as UserId;

function auditor(overrides: Partial<Organization>): Organization {
  return buildTestOrganization({
    id: "org-id",
    enabled: true,
    usePam: true,
    useEvents: true,
    type: OrganizationUserType.Admin,
    ...overrides,
  });
}

describe("PamRoutingModule", () => {
  let organization: Organization;
  let router: MockProxy<Router>;
  let configService: MockProxy<ConfigService>;

  beforeEach(() => {
    router = mock<Router>();
    configService = mock<ConfigService>();
    const organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockImplementation(() => of([organization]));

    TestBed.configureTestingModule({
      imports: [PamRoutingModule],
      providers: [
        { provide: Router, useValue: router },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: OrganizationService, useValue: organizationService },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: I18nService, useValue: mock<I18nService>() },
        { provide: SyncService, useValue: mock<SyncService>() },
        { provide: ConfigService, useValue: configService },
        { provide: LogService, useValue: mock<LogService>() },
      ],
    });
  });

  function guard(path: string, index = 0): CanActivateFn {
    const shell = TestBed.inject(ROUTES).flat()[0];
    const route = shell.children?.find((child: Route) => child.path === path);
    return route?.canActivate?.[index] as CanActivateFn;
  }

  const activate = (path = "audit", index = 0) =>
    TestBed.runInInjectionContext(() =>
      guard(path, index)(
        { params: { organizationId: "org-id" } } as unknown as ActivatedRouteSnapshot,
        { root: { queryParamMap: convertToParamMap({}) } } as RouterStateSnapshot,
      ),
    );

  it("opens the audit log to an admin who can read event logs", async () => {
    organization = auditor({});
    await expect(activate()).resolves.toBe(true);
  });

  it("keeps a provider user out of the audit log, which refuses providers", async () => {
    const bounce = new UrlTree();
    router.createUrlTree.mockReturnValue(bounce);
    organization = auditor({ type: OrganizationUserType.Owner, isProviderUser: true });

    await expect(activate()).resolves.toBe(bounce);
    expect(router.createUrlTree).toHaveBeenCalledWith(["/organizations", "org-id"]);
  });

  describe("access-coverage", () => {
    const activateFlag = () => activate("access-coverage", 0);
    const activatePermission = () => activate("access-coverage", 1);

    function member(overrides: Partial<Organization>): Organization {
      return buildTestOrganization({
        id: "org-id",
        enabled: true,
        usePam: true,
        type: OrganizationUserType.Admin,
        ...overrides,
      });
    }

    it("is closed while the governance flag is off", async () => {
      configService.getFeatureFlag.mockResolvedValue(false);

      await expect(activateFlag()).resolves.toBe(false);
      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.PamGovernanceCoverage);
    });

    it("is open while the governance flag is on", async () => {
      configService.getFeatureFlag.mockResolvedValue(true);

      await expect(activateFlag()).resolves.toBe(true);
    });

    it("opens to an admin", async () => {
      organization = member({});
      await expect(activatePermission()).resolves.toBe(true);
    });

    it("opens to a custom member holding AccessReports", async () => {
      organization = buildTestOrganization({
        id: "org-id",
        enabled: true,
        usePam: true,
        type: OrganizationUserType.Custom,
        permissions: { accessReports: true },
      });
      await expect(activatePermission()).resolves.toBe(true);
    });

    describe("bounces", () => {
      let bounce: UrlTree;

      beforeEach(() => {
        bounce = new UrlTree();
        router.createUrlTree.mockReturnValue(bounce);
      });

      it("a provider user, whom isAdmin counts as an Owner", async () => {
        organization = member({ type: OrganizationUserType.Owner, isProviderUser: true });

        await expect(activatePermission()).resolves.toBe(bounce);
        expect(router.createUrlTree).toHaveBeenCalledWith(["/organizations", "org-id"]);
      });

      it("an admin of an organization without PAM", async () => {
        organization = member({ usePam: false });

        await expect(activatePermission()).resolves.toBe(bounce);
      });

      it("a custom member without AccessReports", async () => {
        organization = buildTestOrganization({
          id: "org-id",
          enabled: true,
          usePam: true,
          type: OrganizationUserType.Custom,
          permissions: { manageAccessRules: true },
        });

        await expect(activatePermission()).resolves.toBe(bounce);
      });
    });
  });
});
