import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { InternalOrganizationServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ToastService } from "@bitwarden/components";

import { AdjustSubscription } from "./adjust-subscription.component";

describe("AdjustSubscription", () => {
  let fixture: ComponentFixture<AdjustSubscription>;
  let component: AdjustSubscription;

  const render = (options: { disabled?: boolean; maxAutoscaleSeats?: number } = {}) => {
    fixture = TestBed.createComponent(AdjustSubscription);
    component = fixture.componentInstance;
    fixture.componentRef.setInput("organizationId", "org-123");
    fixture.componentRef.setInput("currentSeatCount", 10);
    fixture.componentRef.setInput("maxAutoscaleSeats", options.maxAutoscaleSeats);
    fixture.componentRef.setInput("seatPrice", 4);
    if (options.disabled != null) {
      fixture.componentRef.setInput("disabled", options.disabled);
    }
    fixture.detectChanges();
  };

  const saveButton = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector("button[type='submit']");

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [AdjustSubscription],
      providers: [
        { provide: I18nService, useValue: i18nService },
        {
          provide: OrganizationApiServiceAbstraction,
          useValue: mock<OrganizationApiServiceAbstraction>(),
        },
        { provide: ToastService, useValue: mock<ToastService>() },
        {
          provide: InternalOrganizationServiceAbstraction,
          useValue: mock<InternalOrganizationServiceAbstraction>(),
        },
        { provide: AccountService, useValue: mock<AccountService>() },
      ],
    }).compileComponents();
  });

  it("disables its form and submit when disabled is true", () => {
    render({ disabled: true, maxAutoscaleSeats: 20 });

    expect(component.adjustSubscriptionForm.disabled).toBe(true);
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps the current seat values visible when disabled is true", () => {
    render({ disabled: true, maxAutoscaleSeats: 20 });

    expect(component.adjustSubscriptionForm.value).toEqual({
      newSeatCount: 10,
      limitSubscription: true,
      newMaxSeats: 20,
    });
  });

  it("leaves its form and submit enabled by default", () => {
    render({ maxAutoscaleSeats: 20 });

    expect(component.adjustSubscriptionForm.enabled).toBe(true);
    expect(saveButton().getAttribute("aria-disabled")).not.toBe("true");
  });
});
