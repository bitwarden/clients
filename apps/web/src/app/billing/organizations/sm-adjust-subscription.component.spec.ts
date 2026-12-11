import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { InternalOrganizationServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ToastService } from "@bitwarden/components";

import {
  SecretsManagerAdjustSubscriptionComponent,
  SecretsManagerSubscriptionOptions,
} from "./sm-adjust-subscription.component";

describe("SecretsManagerAdjustSubscriptionComponent", () => {
  let fixture: ComponentFixture<SecretsManagerAdjustSubscriptionComponent>;
  let component: SecretsManagerAdjustSubscriptionComponent;

  const options: SecretsManagerSubscriptionOptions = {
    interval: "year",
    seatCount: 3,
    maxAutoscaleSeats: 5,
    seatPrice: 6,
    baseServiceAccountCount: 50,
    graceServiceAccounts: 0,
    additionalServiceAccounts: 10,
    maxAutoscaleServiceAccounts: 80,
    additionalServiceAccountPrice: 0.5,
  };

  const render = (disabled?: boolean) => {
    fixture = TestBed.createComponent(SecretsManagerAdjustSubscriptionComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput("organizationId", "org-123");
    fixture.componentRef.setInput("options", options);
    if (disabled != null) {
      fixture.componentRef.setInput("disabled", disabled);
    }
    fixture.detectChanges();
  };

  const saveButton = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector("button[type='submit']");

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [SecretsManagerAdjustSubscriptionComponent],
      providers: [
        { provide: I18nService, useValue: i18nService },
        {
          provide: OrganizationApiServiceAbstraction,
          useValue: mock<OrganizationApiServiceAbstraction>(),
        },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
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
    render(true);

    expect(component.formGroup.disabled).toBe(true);
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps the current values and limit fields visible when disabled is true", () => {
    render(true);

    expect(component.formGroup.value).toEqual({
      seatCount: 3,
      limitSeats: true,
      maxAutoscaleSeats: 5,
      additionalServiceAccounts: 10,
      limitServiceAccounts: true,
      maxAutoscaleServiceAccounts: 80,
    });
    expect(fixture.nativeElement.querySelector("#smSeatLimit")).not.toBeNull();
  });

  it("leaves its form and submit enabled by default", () => {
    render();

    expect(component.formGroup.enabled).toBe(true);
    expect(saveButton().getAttribute("aria-disabled")).not.toBe("true");
  });
});
