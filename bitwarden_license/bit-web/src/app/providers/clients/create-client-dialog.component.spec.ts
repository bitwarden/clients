import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

// bit-dialog uses browser observers not available in jsdom
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));
global.IntersectionObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { PlanType, ProductTierType } from "@bitwarden/common/billing/enums";
import { PlanResponse } from "@bitwarden/common/billing/models/response/plan.response";
import { ProviderSubscriptionResponse } from "@bitwarden/common/billing/models/response/provider-subscription-response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DIALOG_DATA, DialogRef, DialogService, ToastService } from "@bitwarden/components";

import { WebProviderService } from "../services/web-provider.service";

import {
  CreateClientDialogComponent,
  CreateClientDialogResultType,
} from "./create-client-dialog.component";

describe("CreateClientDialogComponent", () => {
  const userId = "user-id";
  const providerId = "provider-id";

  const teamsPlan = new PlanResponse({
    Type: PlanType.TeamsMonthly,
    ProductTier: ProductTierType.Teams,
    Name: "Teams (Monthly)",
    IsAnnual: false,
    PasswordManager: { ProviderPortalSeatPrice: 4 },
  });
  const enterprisePlan = new PlanResponse({
    Type: PlanType.EnterpriseAnnually,
    ProductTier: ProductTierType.Enterprise,
    Name: "Enterprise (Annually)",
    IsAnnual: true,
    PasswordManager: { ProviderPortalSeatPrice: 72 },
  });
  const plans = [teamsPlan, enterprisePlan];

  // Teams: 60 open seats. Enterprise: 5 open seats.
  const providerPlans = [
    {
      PlanName: "Teams (Monthly)",
      Type: PlanType.TeamsMonthly,
      SeatMinimum: 100,
      AssignedSeats: 40,
      PurchasedSeats: 0,
    },
    {
      PlanName: "Enterprise (Annually)",
      Type: PlanType.EnterpriseAnnually,
      SeatMinimum: 100,
      AssignedSeats: 95,
      PurchasedSeats: 0,
    },
  ];

  let fixture: ComponentFixture<CreateClientDialogComponent>;
  let billingApiService: MockProxy<BillingApiServiceAbstraction>;
  let webProviderService: MockProxy<WebProviderService>;
  let dialogRef: MockProxy<DialogRef<CreateClientDialogResultType>>;
  let toastService: MockProxy<ToastService>;
  let i18nService: MockProxy<I18nService>;

  beforeEach(() => {
    billingApiService = mock();
    webProviderService = mock();
    dialogRef = mock();
    // A mock proxy answers every property with a (truthy) function; the dialog reads these as flags.
    Object.assign(dialogRef, { disableClose: false, isDrawer: false });
    toastService = mock();
    i18nService = mock();
    i18nService.t.mockImplementation((key: string, ...params: (string | number | undefined)[]) =>
      [key, ...params].filter((p) => p != null).join(" "),
    );
  });

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  // The dialog opens before the subscription arrives, so the API promise is resolved by the test
  // only after the first render has settled, as it would be with a real HTTP response.
  let resolveSubscription: (subscription: ProviderSubscriptionResponse) => void;

  async function render() {
    billingApiService.getProviderSubscription.mockReturnValue(
      new Promise((resolve) => {
        resolveSubscription = resolve;
      }),
    );

    await TestBed.configureTestingModule({
      imports: [CreateClientDialogComponent],
      providers: [
        provideNoopAnimations(),
        { provide: DIALOG_DATA, useValue: { providerId, plans } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: BillingApiServiceAbstraction, useValue: billingApiService },
        { provide: WebProviderService, useValue: webProviderService },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: i18nService },
        { provide: AccountService, useValue: { activeAccount$: of({ id: userId }) } },
      ],
    })
      // DialogModule provides its own DialogService inside the component's standalone injector,
      // which would shadow a module-level mock.
      .overrideProvider(DialogService, { useValue: mock<DialogService>() })
      .compileComponents();

    fixture = TestBed.createComponent(CreateClientDialogComponent);
    await settle();
  }

  async function renderWith(
    discountPercentage: number | null = null,
    subscriptionPlans: unknown[] = providerPlans,
  ) {
    await render();
    resolveSubscription(
      new ProviderSubscriptionResponse({ discountPercentage, plans: subscriptionPlans }),
    );
    await settle();
  }

  const element = (): HTMLElement => fixture.nativeElement;
  const visibleText = () => element().textContent?.replace(/\s+/g, " ") ?? "";
  const spinner = () => element().querySelector("bit-spinner");
  const planCards = () =>
    Array.from(element().querySelectorAll<HTMLElement>("[id^='create-client-dialog_plan_']"));
  const planCard = (planType: PlanType) =>
    element().querySelector<HTMLElement>(`#create-client-dialog_plan_${planType}`);
  const teamsCard = () => rendered(planCard(PlanType.TeamsMonthly), "Teams card");
  const enterpriseCard = () => rendered(planCard(PlanType.EnterpriseAnnually), "Enterprise card");
  const organizationNameInput = () =>
    element().querySelector<HTMLInputElement>("#create-client-dialog_input_organization-name");
  const clientOwnerEmailInput = () =>
    element().querySelector<HTMLInputElement>("#create-client-dialog_input_client-owner-email");
  const seatsInput = () =>
    element().querySelector<HTMLInputElement>("#create-client-dialog_input_seats");
  const addButton = () =>
    element().querySelector<HTMLButtonElement>("#create-client-dialog_button_add");
  const cancelButton = () =>
    element().querySelector<HTMLButtonElement>("#create-client-dialog_button_cancel");

  function rendered<T>(value: T | null | undefined, what: string): T {
    if (value == null) {
      throw new Error(`${what} is not rendered`);
    }
    return value;
  }

  async function type(input: HTMLInputElement | null, value: string) {
    const target = rendered(input, "input");
    target.value = value;
    target.dispatchEvent(new Event("input"));
    await settle();
  }

  async function fillValidForm() {
    await type(organizationNameInput(), "Acme Inc");
    await type(clientOwnerEmailInput(), "owner@acme.example");
    await type(seatsInput(), "3");
  }

  it("replaces the spinner with the plan cards once the subscription arrives", async () => {
    await render();
    expect(spinner()).not.toBeNull();
    expect(planCards()).toHaveLength(0);

    resolveSubscription(new ProviderSubscriptionResponse({ plans: providerPlans }));
    await settle();

    expect(spinner()).toBeNull();
    expect(planCards()).toHaveLength(2);
    expect(visibleText()).toContain("planNameTeams");
    expect(visibleText()).toContain("planNameEnterprise");
  });

  it("shows the monthly cost per member of each plan", async () => {
    await renderWith();

    expect(teamsCard().textContent).toContain("$4.00");
    expect(teamsCard().textContent).toContain("monthPerMember");
    expect(enterpriseCard().textContent).toContain("$6.00");
    expect(enterpriseCard().textContent).toContain("monthPerMemberBilledAnnually");
  });

  it("applies the provider discount to the plan prices and shows the discount badge", async () => {
    await renderWith(50);

    expect(visibleText()).toContain("providerDiscount 50");
    expect(teamsCard().textContent).toContain("$2.00");
  });

  it("does not show a discount badge when the provider has no discount", async () => {
    await renderWith();

    expect(visibleText()).not.toContain("providerDiscount");
  });

  it("preselects the first plan and selects another plan when it is clicked", async () => {
    await renderWith();

    expect(teamsCard().textContent).toContain("selected");
    expect(enterpriseCard().textContent).not.toContain("selected");

    enterpriseCard().click();
    await settle();

    expect(teamsCard().textContent).not.toContain("selected");
    expect(enterpriseCard().textContent).toContain("selected");
  });

  it("shows how many open seats remain for the selected plan", async () => {
    await renderWith();

    // Teams has 60 open seats, 1 requested
    expect(visibleText()).toContain("59 unassignedseatsdescription");
    expect(visibleText()).not.toContain("purchaseseatdescription");
  });

  it("shows how many seats would be purchased when the request exceeds the open seats", async () => {
    await renderWith();

    enterpriseCard().click();
    await type(seatsInput(), "8");

    // Enterprise has 5 open seats, 8 requested
    expect(visibleText()).toContain("0 unassignedseatsdescription");
    expect(visibleText()).toContain("3 purchaseseatdescription");
  });

  it("counts every requested seat as purchased once the plan already has purchased seats", async () => {
    // Teams has already bought 10 seats beyond its minimum, so there are no open seats left
    await renderWith(null, [{ ...providerPlans[0], AssignedSeats: 110, PurchasedSeats: 10 }]);
    await type(seatsInput(), "4");

    expect(visibleText()).toContain("0 unassignedseatsdescription");
    expect(visibleText()).toContain("4 purchaseseatdescription");
  });

  it("asks for the required fields and does not create the organization when the form is empty", async () => {
    await renderWith();

    rendered(addButton(), "add button").click();
    await settle();

    expect(visibleText()).toContain("inputRequired");
    expect(webProviderService.createClientOrganization).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("does not create the organization while the organization name is too long", async () => {
    await renderWith();
    await type(organizationNameInput(), "a".repeat(51));

    rendered(addButton(), "add button").click();
    await settle();

    expect(visibleText()).toContain("inputMaxLength 50");
    expect(webProviderService.createClientOrganization).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("creates the organization for the selected plan, shows the success toast and closes with submitted", async () => {
    await renderWith();
    enterpriseCard().click();
    await fillValidForm();

    rendered(addButton(), "add button").click();
    await settle();

    expect(webProviderService.createClientOrganization).toHaveBeenCalledWith(
      providerId,
      "Acme Inc",
      "owner@acme.example",
      PlanType.EnterpriseAnnually,
      3,
      userId,
    );
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "createdNewClient" }),
    );
    expect(dialogRef.close).toHaveBeenCalledWith(CreateClientDialogResultType.Submitted);
  });

  it("keeps the dialog open without a success toast when creating the organization fails", async () => {
    await renderWith();
    await fillValidForm();
    webProviderService.createClientOrganization.mockRejectedValue(new Error("create failed"));

    rendered(addButton(), "add button").click();
    await settle();

    expect(toastService.showToast).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("closes without creating anything when the user cancels", async () => {
    await renderWith();
    await fillValidForm();

    rendered(cancelButton(), "cancel button").click();
    await settle();

    expect(webProviderService.createClientOrganization).not.toHaveBeenCalled();
    expect(dialogRef.close).toHaveBeenCalledWith(CreateClientDialogResultType.Closed);
  });
});
