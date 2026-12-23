import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, convertToParamMap, RouterModule } from "@angular/router";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import type { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService, IconTileComponent, SideNavService } from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";

import { OrgSwitcherComponent } from "./org-switcher.component";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

describe("OrgSwitcherComponent", () => {
  let fixture: ComponentFixture<OrgSwitcherComponent>;

  const userId = "user-id" as UserId;
  const organization = { id: "org-1", name: "Test Org", enabled: true } as Organization;

  const i18nService = mock<I18nService>();
  const organizationService = mock<OrganizationService>();

  beforeEach(async () => {
    i18nService.t.mockImplementation((key: string) => key);
    organizationService.organizations$.mockReturnValue(of([organization]));

    await TestBed.configureTestingModule({
      imports: [RouterModule.forRoot([]), OrgSwitcherComponent],
      providers: [
        { provide: I18nService, useValue: i18nService },
        { provide: OrganizationService, useValue: organizationService },
        { provide: AccountService, useValue: { activeAccount$: of({ id: userId }) } },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: BillingApiServiceAbstraction, useValue: mock<BillingApiServiceAbstraction>() },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ organizationId: organization.id })) },
        },
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
      ],
    }).compileComponents();
  });

  function render(): void {
    fixture = TestBed.createComponent(OrgSwitcherComponent);
    const sideNavService = TestBed.inject(SideNavService);
    // Nav items only render their text when the side nav is expanded.
    sideNavService.open.set(true);
    fixture.componentRef.setInput("open", true);
    fixture.detectChanges();
  }

  it.each([
    [ProductTierType.Enterprise, "purple"],
    [ProductTierType.Families, "teal"],
  ])("colors the active organization's tile by plan (%s)", (tier, variant) => {
    organizationService.organizations$.mockReturnValue(
      of([{ ...organization, productTierType: tier } as Organization]),
    );

    render();

    const tile = fixture.debugElement.query(By.directive(IconTileComponent))
      .componentInstance as IconTileComponent;
    expect(tile.variant()).toBe(variant);
  });
});
