import { ComponentFixture, TestBed } from "@angular/core/testing";
import { UntypedFormControl, UntypedFormGroup } from "@angular/forms";
import { BehaviorSubject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { OrganizationInformationComponent } from "./organization-information.component";

describe("OrganizationInformationComponent", () => {
  let fixture: ComponentFixture<OrganizationInformationComponent>;

  async function setup(isProvider = false, nameOnly = false) {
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
    component.nameOnly = nameOnly;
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
  describe("nameOnly", () => {
    // The trial initiation wizard renders this step as <app-org-info [nameOnly]="true">, and gates
    // its submit button on the bound form group's name control.
    it("renders only the organization name field", async () => {
      await setup(false, true);

      const fields = fixture.nativeElement.querySelectorAll("bit-form-field");
      expect(fields.length).toBe(1);
      expect(fixture.nativeElement.querySelector('input[formcontrolname="name"]')).not.toBeNull();
      expect(
        fixture.nativeElement.querySelector('input[formcontrolname="billingEmail"]'),
      ).toBeNull();
    });

    it("feeds a typed organization name into the bound form group", async () => {
      const component = await setup(false, true);

      const nameInput: HTMLInputElement = fixture.nativeElement.querySelector(
        'input[formcontrolname="name"]',
      );
      nameInput.value = "Wizard Org";
      nameInput.dispatchEvent(new Event("input"));
      fixture.detectChanges();

      expect(component.formGroup!.controls.name.value).toBe("Wizard Org");
    });
  });
});
