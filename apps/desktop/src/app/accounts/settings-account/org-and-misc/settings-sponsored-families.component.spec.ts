import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { FreeFamiliesPolicyService } from "@bitwarden/angular/billing/sponsored-families/free-families-policy.service";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { OrganizationSponsorshipApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/organizations/organization-sponsorship-api.service.abstraction";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PlanSponsorshipType } from "@bitwarden/common/billing/enums";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";

import { DesktopPremiumBillingService } from "../premium-billing/premium-billing.service";

import {
  SettingsSponsoredFamiliesComponent,
  SponsorshipStatus,
  sponsorshipStatus,
} from "./settings-sponsored-families.component";

const userId = "user-id" as UserId;

function org(values: Partial<Organization>): Organization {
  return Object.assign(Object.create(Organization.prototype) as Organization, {
    familySponsorshipAvailable: false,
    isAdminInitiated: false,
    familySponsorshipFriendlyName: undefined,
    ...values,
  });
}

describe("sponsorshipStatus", () => {
  it.each([
    [
      { familySponsorshipToDelete: true, familySponsorshipValidUntil: new Date() },
      false,
      "revokeWhenExpired",
    ],
    [{ familySponsorshipToDelete: true }, false, "requestRemoved"],
    [{ familySponsorshipValidUntil: new Date() }, false, "active"],
    [{}, false, "sent"],
    [{ familySponsorshipLastSyncDate: new Date() }, true, "sent"],
    [{}, true, "requested"],
  ] as [Partial<Organization>, boolean, SponsorshipStatus][])(
    "%o (selfHosted %s) is %s",
    (values, selfHosted, expected) => {
      expect(sponsorshipStatus(org(values), selfHosted)).toBe(expected);
    },
  );
});

describe("SettingsSponsoredFamiliesComponent", () => {
  let fixture: ComponentFixture<SettingsSponsoredFamiliesComponent>;
  let component: SettingsSponsoredFamiliesComponent;
  let apiService: MockProxy<ApiService>;
  let sponsorshipApi: MockProxy<OrganizationSponsorshipApiServiceAbstraction>;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let validationService: MockProxy<ValidationService>;
  let syncService: MockProxy<SyncService>;
  let selfHost$: BehaviorSubject<boolean>;
  let showFreeFamilies$: BehaviorSubject<boolean>;
  let organizations$: BehaviorSubject<Organization[]>;
  let policies$: BehaviorSubject<Policy[]>;

  const enterprise = org({ id: "org-1" as any, name: "Acme", familySponsorshipAvailable: true });
  const sentSponsorship = org({
    id: "org-2" as any,
    name: "Globex",
    familySponsorshipFriendlyName: "family@example.com",
  });
  const activeSponsorship = org({
    id: "org-3" as any,
    name: "Initech",
    familySponsorshipFriendlyName: "kin@example.com",
    familySponsorshipValidUntil: new Date(2030, 0, 2),
  });

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  function render() {
    fixture = TestBed.createComponent(SettingsSponsoredFamiliesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(async () => {
    apiService = mock<ApiService>();
    sponsorshipApi = mock<OrganizationSponsorshipApiServiceAbstraction>();
    dialogService = mock<DialogService>();
    toastService = mock<ToastService>();
    validationService = mock<ValidationService>();
    syncService = mock<SyncService>();
    selfHost$ = new BehaviorSubject(false);
    syncService.fullSync.mockResolvedValue(true);

    showFreeFamilies$ = new BehaviorSubject(true);
    organizations$ = new BehaviorSubject<Organization[]>([enterprise]);
    policies$ = new BehaviorSubject<Policy[]>([]);

    const organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(organizations$);
    const policyService = mock<PolicyService>();
    policyService.policiesByType$.mockReturnValue(policies$);
    const freeFamiliesPolicyService = mock<FreeFamiliesPolicyService>();
    Object.defineProperty(freeFamiliesPolicyService, "showFreeFamilies$", {
      get: () => showFreeFamilies$,
    });
    const pricing = mock<SubscriptionPricingServiceAbstraction>();
    pricing.getPersonalSubscriptionPricingTiers$.mockReturnValue(
      of([
        { id: PersonalSubscriptionPricingTierIds.Families, passwordManager: { annualPrice: 40 } },
      ] as any),
    );
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) => {
      const params = args.filter((arg) => arg !== undefined);
      return params.length ? `${key}(${params.join("|")})` : key;
    });
    (i18nService as any).locale$ = of("en-US");

    await TestBed.configureTestingModule({
      imports: [SettingsSponsoredFamiliesComponent],
      providers: [
        { provide: ApiService, useValue: apiService },
        {
          provide: AccountService,
          useValue: mockAccountServiceWith(userId, { email: "me@example.com" }),
        },
        { provide: OrganizationService, useValue: organizationService },
        { provide: PolicyService, useValue: policyService },
        { provide: FreeFamiliesPolicyService, useValue: freeFamiliesPolicyService },
        { provide: OrganizationSponsorshipApiServiceAbstraction, useValue: sponsorshipApi },
        { provide: SubscriptionPricingServiceAbstraction, useValue: pricing },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: DesktopPremiumBillingService, useValue: { selfHost$ } },
        { provide: ValidationService, useValue: validationService },
        { provide: SyncService, useValue: syncService },
        { provide: DialogService, useValue: dialogService },
        { provide: ToastService, useValue: toastService },
      ],
    }).compileComponents();
  });

  it("is hidden when free families is not offered (gov mode, policy, or no sponsoring org)", () => {
    showFreeFamilies$.next(false);
    render();

    expect(component.available()).toBe(false);
    expect(query("[role='group']")).toBeNull();
  });

  it("renders the group header, card and row id when available", () => {
    render();

    expect(component.available()).toBe(true);
    expect(query("[role='group']")?.getAttribute("aria-labelledby")).toBe(
      "settings-sponsored-families-header",
    );
    expect(query("bit-card-segmented")).not.toBeNull();
    expect(query("#settings-row-sponsoredFamilies")).not.toBeNull();
  });

  it("preselects the only redeemable organization", () => {
    render();

    expect(component["form"].controls.organizationId.value).toBe("org-1");
  });

  it("hides the redeem form when the sponsorship policy disables every offer", () => {
    policies$.next([
      {
        organizationId: "org-1",
        type: PolicyType.FreeFamiliesSponsorship,
        enabled: true,
      } as Policy,
    ]);
    render();

    expect(query("[data-testid='settings-sponsored-families-redeem']")).toBeNull();
  });

  it("rejects the active account's own email", async () => {
    render();
    const email = component["form"].controls.email;

    email.setValue("ME@example.com");
    await fixture.whenStable();

    expect(email.hasError("cannotSponsorSelf")).toBe(true);
  });

  it("does not call the API when the form is invalid", async () => {
    render();

    await component["redeem"]();

    expect(apiService.postCreateSponsorship).not.toHaveBeenCalled();
  });

  it("redeems an offer, toasts, resets and syncs", async () => {
    render();
    component["form"].controls.email.setValue("family@example.com");
    await fixture.whenStable();

    await component["redeem"]();

    expect(apiService.postCreateSponsorship).toHaveBeenCalledWith("org-1", {
      sponsoredEmail: "family@example.com",
      planSponsorshipType: PlanSponsorshipType.FamiliesForEnterprise,
      friendlyName: "family@example.com",
    });
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "sponsorshipCreated" }),
    );
    expect(component["form"].controls.email.value).toBe("");
    expect(component["form"].controls.organizationId.value).toBe("org-1");
    expect(syncService.fullSync).toHaveBeenCalledWith(true);
  });

  it("shows the API error when redeeming fails", async () => {
    render();
    component["form"].controls.email.setValue("family@example.com");
    await fixture.whenStable();
    const error = new Error("nope");
    apiService.postCreateSponsorship.mockRejectedValueOnce(error);

    await component["redeem"]();

    expect(validationService.showError).toHaveBeenCalledWith(error);
    expect(toastService.showToast).not.toHaveBeenCalled();
  });

  it("lists sponsorships with their status and only offers resend for unaccepted cloud offers", () => {
    organizations$.next([enterprise, sentSponsorship, activeSponsorship]);
    render();

    const statuses = Array.from(
      fixture.nativeElement.querySelectorAll("[data-testid='settings-sponsorship-status']"),
    ).map((el: any) => el.textContent.replace("status:", "").trim());
    expect(statuses).toEqual(["sent", "active"]);
    const rows = component["sponsorships"]();
    expect(rows.map((r) => r.canResend)).toEqual([true, false]);
  });

  it("does not offer resend on self-hosted servers", () => {
    selfHost$.next(true);
    organizations$.next([sentSponsorship]);
    render();

    expect(component["sponsorships"]()[0].canResend).toBe(false);
  });

  it("does not remove a sponsorship when the confirmation is cancelled", async () => {
    render();
    dialogService.openSimpleDialog.mockResolvedValue(false);

    await component["removeSponsorship"](sentSponsorship);

    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "warning",
        content: "updatedRevokeSponsorshipConfirmationForSentSponsorship(family@example.com)",
      }),
    );
    expect(sponsorshipApi.deleteRevokeSponsorship).not.toHaveBeenCalled();
  });

  it("confirms with the renewal price for an active sponsorship, then removes it", async () => {
    render();
    dialogService.openSimpleDialog.mockResolvedValue(true);

    await component["removeSponsorship"](activeSponsorship);

    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        content: "revokeSponsorshipAcceptedWithPriceConfirmation(kin@example.com|$40|01/02/2030)",
      }),
    );
    expect(sponsorshipApi.deleteRevokeSponsorship).toHaveBeenCalledWith("org-3");
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "reclaimedFreePlan" }),
    );
    expect(syncService.fullSync).toHaveBeenCalledWith(true);
  });

  it("shows the API error when removing fails", async () => {
    render();
    dialogService.openSimpleDialog.mockResolvedValue(true);
    const error = new Error("nope");
    sponsorshipApi.deleteRevokeSponsorship.mockRejectedValueOnce(error);

    await component["removeSponsorship"](sentSponsorship);

    expect(validationService.showError).toHaveBeenCalledWith(error);
    expect(toastService.showToast).not.toHaveBeenCalled();
  });

  it("resends a pending offer", async () => {
    render();

    await component["resendEmail"](sentSponsorship);

    expect(sponsorshipApi.postResendOwnSponsorshipOffer).toHaveBeenCalledWith("org-2");
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "emailSent" }),
    );
  });
});
