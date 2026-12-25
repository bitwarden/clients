import { ComponentFixture, TestBed } from "@angular/core/testing";
import { UntypedFormControl, UntypedFormGroup } from "@angular/forms";
import { BehaviorSubject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { OrganizationInformationComponent } from "./organization-information.component";

describe("OrganizationInformationComponent", () => {
  let fixture: ComponentFixture<OrganizationInformationComponent>;

  async function setup(isProvider = false) {
    await TestBed.configureTestingModule({
      imports: [OrganizationInformationComponent],
      providers: [
        {
          provide: AccountService,
          useValue: {
            activeAccount$: new BehaviorSubject({ id: "user-id", email: "test@example.com" }),
          },
        },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(OrganizationInformationComponent);
    const component = fixture.componentInstance;
    component.createOrganization = true;
    component.isProvider = isProvider;
    component.formGroup = new UntypedFormGroup({
      name: new UntypedFormControl(""),
      billingEmail: new UntypedFormControl(""),
      clientOwnerEmail: new UntypedFormControl(""),
    });
    fixture.detectChanges();
    await fixture.whenStable();
    return component;
  }

  it("renders the client owner email field for providers", async () => {
    await setup(true);

    const inputs = fixture.nativeElement.querySelectorAll("input");
    expect(inputs.length).toBe(3);
    expect(inputs[2].getAttribute("formcontrolname")).toBe("clientOwnerEmail");
  });
});
