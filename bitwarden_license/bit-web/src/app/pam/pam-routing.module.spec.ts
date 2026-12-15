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
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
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

  beforeEach(() => {
    router = mock<Router>();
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
      ],
    });
  });

  function auditGuard(): CanActivateFn {
    const shell = TestBed.inject(ROUTES).flat()[0];
    const audit = shell.children?.find((route: Route) => route.path === "audit");
    return audit?.canActivate?.[0] as CanActivateFn;
  }

  const activate = () =>
    TestBed.runInInjectionContext(() =>
      auditGuard()(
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
});
