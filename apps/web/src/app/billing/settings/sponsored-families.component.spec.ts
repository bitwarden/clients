import { TestBed } from "@angular/core/testing";
import { FormBuilder } from "@angular/forms";
import { Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { FreeFamiliesPolicyService } from "@bitwarden/angular/billing/sponsored-families/free-families-policy.service";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { OrganizationData } from "@bitwarden/common/admin-console/models/data/organization.data";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { ToastService } from "@bitwarden/components";

import { SponsoredFamiliesComponent } from "./sponsored-families.component";

function makeOrg(id: string, data: Partial<OrganizationData>): Organization {
  return new Organization({ id, name: id, ...data } as OrganizationData);
}

describe("SponsoredFamiliesComponent", () => {
  const organizationService = mock<OrganizationService>();
  const policyService = mock<PolicyService>();
  const accountService = mock<AccountService>();
  const configService = mock<ConfigService>();
  const freeFamiliesPolicyService = mock<FreeFamiliesPolicyService>();

  let component: SponsoredFamiliesComponent;

  beforeEach(() => {
    accountService.activeAccount$ = of({ id: "user-id" } as any);
    configService.getFeatureFlag$.mockReturnValue(of(false));
    policyService.policiesByType$.mockReturnValue(of([]));
    Object.defineProperty(freeFamiliesPolicyService, "showFreeFamilies$", {
      value: of(true),
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [{ provide: ConfigService, useValue: configService }],
    });

    component = TestBed.runInInjectionContext(
      () =>
        new SponsoredFamiliesComponent(
          mock<ApiService>(),
          mock<I18nService>(),
          mock<PlatformUtilsService>(),
          mock<SyncService>(),
          organizationService,
          new FormBuilder(),
          accountService,
          mock<ToastService>(),
          policyService,
          freeFamiliesPolicyService,
          mock<Router>(),
        ),
    );
  });

  afterEach(() => component.ngOnDestroy());

  it("lists only organizations where the user has sent a sponsorship", async () => {
    organizationService.organizations$.mockReturnValue(
      of([
        makeOrg("sponsoring", { familySponsorshipFriendlyName: "friend@example.com" }),
        makeOrg("member-without-sponsorship", { familySponsorshipFriendlyName: null }),
        makeOrg("provider-client", { familySponsorshipFriendlyName: null, isProviderUser: true }),
        makeOrg("admin-initiated", {
          familySponsorshipFriendlyName: "friend@example.com",
          isAdminInitiated: true,
        }),
      ]),
    );

    await component.ngOnInit();

    const orgs = await firstValueFrom(component.activeSponsorshipOrgs$);
    expect(orgs.map((o) => o.id)).toEqual(["sponsoring"]);
    expect(await firstValueFrom(component.anyActiveSponsorships$)).toBe(true);
  });

  it("shows no table when the user has not sent any sponsorship", async () => {
    organizationService.organizations$.mockReturnValue(
      of([
        makeOrg("provider-client", { familySponsorshipFriendlyName: null, isProviderUser: true }),
      ]),
    );

    await component.ngOnInit();

    expect(await firstValueFrom(component.anyActiveSponsorships$)).toBe(false);
  });
});
