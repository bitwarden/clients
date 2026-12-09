import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";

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

import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions";
import { ProviderSubscriptionResponse } from "@bitwarden/common/billing/models/response/provider-subscription-response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  ProviderApiServiceAbstraction,
  ProviderUserType,
  ProviderData,
  Provider,
  UpdateProviderOrganizationRequest,
  ProviderOrganizationOrganizationDetailsResponse,
} from "@bitwarden/common/provider";
import { DIALOG_DATA, DialogRef, DialogService } from "@bitwarden/components";
import { BillingNotificationService } from "@bitwarden/web-vault/app/billing/services/billing-notification.service";

import {
  ManageClientSubscriptionDialogComponent,
  ManageClientSubscriptionDialogResultType,
} from "./manage-client-subscription-dialog.component";

type PlanSeats = { seatMinimum: number; assignedSeats: number; purchasedSeats: number };

describe("ManageClientSubscriptionDialogComponent", () => {
  const providerId = "provider-id";
  const organizationId = "organization-id";
  const planName = "Teams (Monthly)";

  // Org currently has 10 seats, 5 occupied. Provider plan has 10 open seats.
  const openSeatsPlan: PlanSeats = { seatMinimum: 100, assignedSeats: 90, purchasedSeats: 0 };
  const purchasedSeatsPlan: PlanSeats = { seatMinimum: 100, assignedSeats: 105, purchasedSeats: 5 };

  let fixture: ComponentFixture<ManageClientSubscriptionDialogComponent>;
  let billingApiService: MockProxy<BillingApiServiceAbstraction>;
  let providerApiService: MockProxy<ProviderApiServiceAbstraction>;
  let dialogRef: MockProxy<DialogRef<ManageClientSubscriptionDialogResultType>>;
  let i18nService: MockProxy<I18nService>;
  let billingNotificationService: MockProxy<BillingNotificationService>;

  beforeEach(() => {
    billingApiService = mock();
    providerApiService = mock();
    dialogRef = mock();
    // A mock proxy answers every property with a (truthy) function; the dialog reads these as flags.
    Object.assign(dialogRef, { disableClose: false, isDrawer: false });
    i18nService = mock();
    billingNotificationService = mock();

    i18nService.t.mockImplementation((key: string) => key);
  });

  const subscription = (plan: PlanSeats | null) =>
    new ProviderSubscriptionResponse({
      plans:
        plan == null
          ? []
          : [
              {
                PlanName: planName,
                SeatMinimum: plan.seatMinimum,
                AssignedSeats: plan.assignedSeats,
                PurchasedSeats: plan.purchasedSeats,
              },
            ],
    });

  async function render(providerType: ProviderUserType, occupiedSeats: number | null) {
    await TestBed.configureTestingModule({
      imports: [ManageClientSubscriptionDialogComponent],
      providers: [
        provideNoopAnimations(),
        {
          provide: DIALOG_DATA,
          useValue: {
            organization: new ProviderOrganizationOrganizationDetailsResponse({
              Id: organizationId,
              Seats: 10,
              OccupiedSeats: occupiedSeats ?? undefined,
              Plan: planName,
              OrganizationName: "Client Org",
            }),
            provider: new Provider({ id: providerId, type: providerType } as ProviderData),
          },
        },
        { provide: DialogRef, useValue: dialogRef },
        { provide: BillingApiServiceAbstraction, useValue: billingApiService },
        { provide: ProviderApiServiceAbstraction, useValue: providerApiService },
        { provide: BillingNotificationService, useValue: billingNotificationService },
        { provide: I18nService, useValue: i18nService },
      ],
    })
      // DialogModule provides its own DialogService inside the component's standalone injector,
      // which would shadow a module-level mock.
      .overrideProvider(DialogService, { useValue: mock<DialogService>() })
      .compileComponents();

    fixture = TestBed.createComponent(ManageClientSubscriptionDialogComponent);
    await settle();
  }

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const createComponent = async (
    providerType: ProviderUserType,
    plan: PlanSeats | null,
    occupiedSeats: number | null = 5,
  ): Promise<ManageClientSubscriptionDialogComponent> => {
    billingApiService.getProviderSubscription.mockResolvedValue(subscription(plan));

    await render(providerType, occupiedSeats);

    return fixture.componentInstance;
  };

  const setAssignedSeats = (component: ManageClientSubscriptionDialogComponent, seats: number) =>
    component["formGroup"].controls.assignedSeats.setValue(seats);

  const assignedSeatsControl = (component: ManageClientSubscriptionDialogComponent) =>
    component["formGroup"].controls.assignedSeats;

  describe("seat validation", () => {
    it("allows a provider admin to add seats", async () => {
      const component = await createComponent(ProviderUserType.ProviderAdmin, purchasedSeatsPlan);

      setAssignedSeats(component, 20);

      expect(assignedSeatsControl(component).hasError("insufficientPermissions")).toBe(false);
    });

    it("blocks a service user with purchased seats from adding seats", async () => {
      const component = await createComponent(ProviderUserType.ServiceUser, purchasedSeatsPlan);

      setAssignedSeats(component, 11);

      expect(assignedSeatsControl(component).errors?.insufficientPermissions).toEqual({
        message: "contactYourProviderForAdditionalSeats",
      });
    });

    it("allows a service user with purchased seats to remove seats", async () => {
      const component = await createComponent(ProviderUserType.ServiceUser, purchasedSeatsPlan);

      setAssignedSeats(component, 8);

      expect(assignedSeatsControl(component).hasError("insufficientPermissions")).toBe(false);
    });

    it("allows a service user with purchased seats to keep the current seats", async () => {
      const component = await createComponent(ProviderUserType.ServiceUser, purchasedSeatsPlan);

      setAssignedSeats(component, 10);

      expect(assignedSeatsControl(component).hasError("insufficientPermissions")).toBe(false);
    });

    it("allows a service user without purchased seats to add seats within the open seats", async () => {
      const component = await createComponent(ProviderUserType.ServiceUser, openSeatsPlan);

      setAssignedSeats(component, 20);

      expect(assignedSeatsControl(component).hasError("insufficientPermissions")).toBe(false);
    });

    it("blocks a service user without purchased seats from adding more than the open seats", async () => {
      const component = await createComponent(ProviderUserType.ServiceUser, openSeatsPlan);

      setAssignedSeats(component, 21);

      expect(assignedSeatsControl(component).errors?.insufficientPermissions).toEqual({
        message: "unassignedSeatsAvailable contactYourProviderForAdditionalSeats",
      });
    });

    it("rejects fewer seats than the organization occupies", async () => {
      const component = await createComponent(ProviderUserType.ProviderAdmin, openSeatsPlan);

      setAssignedSeats(component, 4);

      expect(assignedSeatsControl(component).hasError("min")).toBe(true);
    });

    it("rejects negative seats when the occupied seats are unknown", async () => {
      const component = await createComponent(ProviderUserType.ProviderAdmin, openSeatsPlan, null);

      setAssignedSeats(component, -1);

      expect(assignedSeatsControl(component).hasError("min")).toBe(true);
    });

    it.each([
      ["with", purchasedSeatsPlan],
      ["without", openSeatsPlan],
    ])(
      "leaves an empty value to the required validator for a service user %s purchased seats",
      async (_, plan) => {
        const component = await createComponent(ProviderUserType.ServiceUser, plan);

        // A cleared number input writes null despite the nonNullable control type
        assignedSeatsControl(component).setValue(null as unknown as number);

        expect(assignedSeatsControl(component).errors).toEqual({ required: true });
      },
    );

    it("stops loading without seat validation when the provider plan is not found", async () => {
      const component = await createComponent(ProviderUserType.ServiceUser, null);

      setAssignedSeats(component, 100);

      expect(component["loading"]()).toBe(false);
      expect(assignedSeatsControl(component).hasError("insufficientPermissions")).toBe(false);
    });
  });

  describe("submit", () => {
    it("updates the client organization and closes the dialog", async () => {
      const component = await createComponent(ProviderUserType.ProviderAdmin, openSeatsPlan);
      setAssignedSeats(component, 12);

      await component["submit"]();

      expect(providerApiService.updateProviderOrganization).toHaveBeenCalledWith(
        providerId,
        organizationId,
        new UpdateProviderOrganizationRequest({ assignedSeats: 12, name: "Client Org" }),
      );
      expect(dialogRef.close).toHaveBeenCalledWith(
        ManageClientSubscriptionDialogResultType.Submitted,
      );
    });

    it("does not update the client organization when the form is invalid", async () => {
      const component = await createComponent(ProviderUserType.ProviderAdmin, openSeatsPlan);
      setAssignedSeats(component, 4);

      await component["submit"]();

      expect(providerApiService.updateProviderOrganization).not.toHaveBeenCalled();
    });
  });

  describe("seat summary", () => {
    it.each([
      [8, 12],
      [15, 5],
      [25, 0],
    ])("shows the unassigned seats left when assigning %i seats", async (seats, expected) => {
      const component = await createComponent(ProviderUserType.ServiceUser, openSeatsPlan);

      setAssignedSeats(component, seats);

      expect(component.unassignedSeats).toBe(expected);
    });

    it.each([
      [openSeatsPlan, 25, 5],
      [openSeatsPlan, 15, -5],
      [purchasedSeatsPlan, 13, 3],
      [purchasedSeatsPlan, 8, -2],
    ])(
      "shows the additional seats purchased for plan %o when assigning %i seats",
      async (plan, seats, expected) => {
        const component = await createComponent(ProviderUserType.ProviderAdmin, plan);

        setAssignedSeats(component, seats);

        expect(component.additionalSeatsPurchased).toBe(expected);
      },
    );

    it.each([
      [purchasedSeatsPlan, 7, 3],
      [purchasedSeatsPlan, 2, 5],
      [openSeatsPlan, 7, 0],
    ])(
      "shows the purchased seats removed for plan %o when assigning %i seats",
      async (plan, seats, expected) => {
        const component = await createComponent(ProviderUserType.ProviderAdmin, plan);

        setAssignedSeats(component, seats);

        expect(component.purchasedSeatsRemoved).toBe(expected);
      },
    );
  });

  describe("rendering", () => {
    // The dialog opens before the subscription arrives, so the API promise is resolved by the test
    // only after the first render has settled, as it would be with a real HTTP response.
    let resolveSubscription: (response: ProviderSubscriptionResponse) => void;

    async function renderBeforeSubscription(providerType: ProviderUserType) {
      billingApiService.getProviderSubscription.mockReturnValue(
        new Promise((resolve) => {
          resolveSubscription = resolve;
        }),
      );

      await render(providerType, 5);
    }

    const element = (): HTMLElement => fixture.nativeElement;
    const visibleText = () => element().textContent?.replace(/\s+/g, " ") ?? "";
    // The submit button shows its own spinner while bitSubmit runs; only the dialog's matters here
    const dialogSpinner = () =>
      Array.from(element().querySelectorAll("bit-spinner")).find(
        (spinner) => spinner.closest("button") == null,
      ) ?? null;
    const seatsInput = () =>
      rendered(
        element().querySelector<HTMLInputElement>(
          "#manage-client-subscription-dialog_input_assigned-seats",
        ),
        "assigned seats input",
      );
    const saveButton = () =>
      rendered(
        element().querySelector<HTMLButtonElement>(
          "#manage-client-subscription-dialog_button_save",
        ),
        "save button",
      );
    const cancelButton = () =>
      rendered(
        element().querySelector<HTMLButtonElement>(
          "#manage-client-subscription-dialog_button_cancel",
        ),
        "cancel button",
      );

    function rendered<T>(value: T | null, what: string): T {
      if (value == null) {
        throw new Error(`${what} is not rendered`);
      }
      return value;
    }

    async function type(input: HTMLInputElement, value: string) {
      input.value = value;
      input.dispatchEvent(new Event("input"));
      await settle();
    }

    async function click(button: HTMLButtonElement) {
      button.click();
      await settle();
    }

    it("replaces the spinner with the seat hint once the subscription arrives", async () => {
      await renderBeforeSubscription(ProviderUserType.ServiceUser);
      expect(dialogSpinner()).not.toBeNull();

      resolveSubscription(subscription(openSeatsPlan));
      await settle();

      expect(dialogSpinner()).toBeNull();
      // i18n keys are echoed back by the mock and the template lower-cases the hint
      expect(visibleText()).toContain("10 unassignedseatsdescription");
    });

    it("disables Save while the assigned seats are below the occupied seats", async () => {
      await createComponent(ProviderUserType.ProviderAdmin, openSeatsPlan);

      await type(seatsInput(), "4");
      // bitButton disables through aria-disabled so the button stays focusable
      expect(saveButton().getAttribute("aria-disabled")).toBe("true");

      await type(seatsInput(), "5");
      expect(saveButton().getAttribute("aria-disabled")).toBeNull();
    });

    it("shows the additional seats purchased when assigning beyond the open seats", async () => {
      await createComponent(ProviderUserType.ServiceUser, openSeatsPlan);

      await type(seatsInput(), "25");

      expect(visibleText()).toContain("0 unassignedseatsdescription");
      expect(visibleText()).toContain("5 purchaseseatdescription");
      expect(visibleText()).not.toContain("purchasedseatsremoved");
    });

    it("hides the seat hint for a service user with purchased seats", async () => {
      await createComponent(ProviderUserType.ServiceUser, purchasedSeatsPlan);

      expect(visibleText()).not.toContain("unassignedseatsdescription");
    });

    it("saves the seats, shows the success toast and closes with submitted", async () => {
      await createComponent(ProviderUserType.ProviderAdmin, openSeatsPlan);
      await type(seatsInput(), "12");

      await click(saveButton());

      expect(providerApiService.updateProviderOrganization).toHaveBeenCalledWith(
        providerId,
        organizationId,
        new UpdateProviderOrganizationRequest({ assignedSeats: 12, name: "Client Org" }),
      );
      expect(billingNotificationService.showSuccess).toHaveBeenCalledWith("subscriptionUpdated");
      expect(dialogRef.close).toHaveBeenCalledWith(
        ManageClientSubscriptionDialogResultType.Submitted,
      );
    });

    it("keeps the dialog open without a success toast when saving fails", async () => {
      const error = new Error("save failed");
      providerApiService.updateProviderOrganization.mockRejectedValue(error);
      await createComponent(ProviderUserType.ProviderAdmin, openSeatsPlan);
      await type(seatsInput(), "12");

      await click(saveButton());

      expect(billingNotificationService.handleError).toHaveBeenCalledWith(error);
      expect(billingNotificationService.showSuccess).not.toHaveBeenCalled();
      expect(dialogRef.close).not.toHaveBeenCalled();
      // The dialog leaves its loading state and keeps the user's input for another attempt
      expect(dialogSpinner()).toBeNull();
      expect(seatsInput().value).toBe("12");
    });

    it("closes without saving when the user cancels", async () => {
      await createComponent(ProviderUserType.ProviderAdmin, openSeatsPlan);
      await type(seatsInput(), "12");

      await click(cancelButton());

      expect(providerApiService.updateProviderOrganization).not.toHaveBeenCalled();
      expect(dialogRef.close).toHaveBeenCalledWith(ManageClientSubscriptionDialogResultType.Closed);
    });
  });
});
