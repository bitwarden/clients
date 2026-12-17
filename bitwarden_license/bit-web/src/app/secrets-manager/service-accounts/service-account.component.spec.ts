import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { of, Subject } from "rxjs";

import {
  AccessPolicyService,
  AccessService,
  AccessTokenView,
  ApiKeyKind,
  CountService,
  ServiceAccountService,
  ServiceAccountView,
} from "@bitwarden/bit-sm";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";

import { ServiceAccountComponent } from "./service-account.component";

describe("ServiceAccountComponent", () => {
  const organizationId = "org-1" as OrganizationId;
  const userId = "user-1" as UserId;

  let fixture: ComponentFixture<ServiceAccountComponent>;
  let organizationService: MockProxy<OrganizationService>;
  let configService: MockProxy<ConfigService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let accessService: MockProxy<AccessService>;
  let countService: MockProxy<CountService>;

  function createComponent(organizations: Partial<Organization>[]) {
    organizationService.organizations$.mockReturnValue(of(organizations as Organization[]));

    // `useEvents` subscribes as soon as the component is built, so there is no
    // need to run change detection or ngOnInit for these tests.
    fixture = TestBed.createComponent(ServiceAccountComponent);
    return fixture.componentInstance;
  }

  beforeEach(async () => {
    organizationService = mock<OrganizationService>();
    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(true));
    platformUtilsService = mock<PlatformUtilsService>();
    accessService = mock<AccessService>();
    countService = mock<CountService>();
    platformUtilsService.isSelfHost.mockReturnValue(false);

    await TestBed.configureTestingModule({
      declarations: [ServiceAccountComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { params: of({ organizationId, serviceAccountId: "sa-1" }) },
        },
        {
          provide: AccountService,
          useValue: { activeAccount$: of({ id: userId } as Account) },
        },
        { provide: OrganizationService, useValue: organizationService },
        {
          provide: ServiceAccountService,
          useValue: mock<ServiceAccountService>({
            serviceAccount$: new Subject<ServiceAccountView>(),
          }),
        },
        { provide: AccessPolicyService, useValue: mock<AccessPolicyService>() },
        { provide: AccessService, useValue: accessService },
        { provide: CountService, useValue: countService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: ConfigService, useValue: configService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
      ],
    })
      // The real template pulls in the tab bar and header. Those are not under test here.
      .overrideTemplate(ServiceAccountComponent, "")
      .compileComponents();
  });

  describe("oidcTabVisible", () => {
    it("is true on cloud with the flag on", () => {
      const component = createComponent([{ id: organizationId }]);

      expect(component["oidcTabVisible"]()).toBe(true);
    });

    it("is false when the flag is off", () => {
      configService.getFeatureFlag$.mockReturnValue(of(false));
      const component = createComponent([{ id: organizationId }]);

      expect(component["oidcTabVisible"]()).toBe(false);
    });

    it("is false on self-hosted", () => {
      platformUtilsService.isSelfHost.mockReturnValue(true);
      const component = createComponent([{ id: organizationId }]);

      expect(component["oidcTabVisible"]()).toBe(false);
    });
  });

  describe("getCounts", () => {
    const counts = { projects: 1, people: 2, accessTokens: 5 } as any;

    it("excludes decrypt-only keys from the access token count", async () => {
      countService.getServiceAccountCounts.mockResolvedValue(counts);
      accessService.getAccessTokens.mockResolvedValue([
        { kind: ApiKeyKind.AccessToken } as AccessTokenView,
        { kind: ApiKeyKind.DecryptOnly } as AccessTokenView,
        { kind: ApiKeyKind.DecryptOnly } as AccessTokenView,
      ]);
      const component = createComponent([{ id: organizationId }]);

      const result = await component["getCounts"](organizationId, "sa-1");

      expect(result.accessTokens).toBe(1);
      expect(result.projects).toBe(1);
    });

    it("uses the server count when the flag is off", async () => {
      configService.getFeatureFlag$.mockReturnValue(of(false));
      countService.getServiceAccountCounts.mockResolvedValue(counts);
      const component = createComponent([{ id: organizationId }]);

      expect((await component["getCounts"](organizationId, "sa-1")).accessTokens).toBe(5);
      expect(accessService.getAccessTokens).not.toHaveBeenCalled();
    });
  });

  describe("useEvents", () => {
    it("is true when the organization in the route has events enabled", () => {
      const component = createComponent([{ id: organizationId, useEvents: true }]);

      expect(component["useEvents"]()).toBe(true);
      expect(organizationService.organizations$).toHaveBeenCalledWith(userId);
    });

    it("is false when the organization in the route has events disabled", () => {
      const component = createComponent([{ id: organizationId, useEvents: false }]);

      expect(component["useEvents"]()).toBe(false);
    });

    it("is false when the organization in the route is not found", () => {
      const component = createComponent([{ id: "other-org" as OrganizationId, useEvents: true }]);

      expect(component["useEvents"]()).toBe(false);
    });
  });
});
