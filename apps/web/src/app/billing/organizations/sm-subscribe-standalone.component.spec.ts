import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { InternalOrganizationServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { PlanResponse } from "@bitwarden/common/billing/models/response/plan.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ToastService } from "@bitwarden/components";

import { SecretsManagerSubscribeStandaloneComponent } from "./sm-subscribe-standalone.component";

describe("SecretsManagerSubscribeStandaloneComponent", () => {
  let fixture: ComponentFixture<SecretsManagerSubscribeStandaloneComponent>;
  let component: SecretsManagerSubscribeStandaloneComponent;

  const plan = {
    productTier: ProductTierType.Teams,
    isAnnual: true,
    SecretsManager: {
      hasAdditionalSeatsOption: true,
      hasAdditionalServiceAccountOption: true,
      seatPrice: 72,
      additionalPricePerServiceAccount: 6,
      baseServiceAccount: 50,
      maxSeats: 0,
      maxProjects: 0,
    },
  } as unknown as PlanResponse;

  const render = (disabled?: boolean) => {
    fixture = TestBed.createComponent(SecretsManagerSubscribeStandaloneComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput("plan", plan);
    fixture.componentRef.setInput("organization", { id: "org-123" } as Organization);
    fixture.componentRef.setInput("customerDiscount", null);
    if (disabled != null) {
      fixture.componentRef.setInput("disabled", disabled);
    }
    fixture.detectChanges();
  };

  const enabledCheckbox = (): HTMLInputElement =>
    fixture.nativeElement.querySelector("input[formcontrolname='enabled']");

  const saveButton = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector("button[type='submit']");

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [SecretsManagerSubscribeStandaloneComponent],
      providers: [
        { provide: I18nService, useValue: i18nService },
        { provide: ApiService, useValue: mock<ApiService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        {
          provide: OrganizationApiServiceAbstraction,
          useValue: mock<OrganizationApiServiceAbstraction>(),
        },
        {
          provide: InternalOrganizationServiceAbstraction,
          useValue: mock<InternalOrganizationServiceAbstraction>(),
        },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: AccountService, useValue: mock<AccountService>() },
      ],
    }).compileComponents();
  });

  it("disables its form and submit when disabled is true", () => {
    render(true);
    // Force the submit button into view; a blocked admin cannot tick the checkbox to reveal it.
    component.formGroup.controls.enabled.setValue(true, { emitEvent: false });
    fixture.detectChanges();

    expect(component.formGroup.disabled).toBe(true);
    expect(enabledCheckbox().disabled).toBe(true);
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
  });

  it("leaves its form and submit enabled by default", () => {
    render();
    enabledCheckbox().click();
    fixture.detectChanges();

    expect(component.formGroup.enabled).toBe(true);
    expect(saveButton().getAttribute("aria-disabled")).not.toBe("true");
  });

  it("keeps the seat controls disabled by default while the checkbox is clear", () => {
    render();

    expect(component.formGroup.controls.userSeats.disabled).toBe(true);
    expect(component.formGroup.controls.additionalServiceAccounts.disabled).toBe(true);
  });

  it("keeps the seat controls disabled after re-enabling while the checkbox is clear", () => {
    render(true);
    fixture.componentRef.setInput("disabled", false);
    fixture.detectChanges();

    expect(component.formGroup.controls.enabled.enabled).toBe(true);
    expect(component.formGroup.controls.userSeats.disabled).toBe(true);
    expect(component.formGroup.controls.additionalServiceAccounts.disabled).toBe(true);
  });
});
