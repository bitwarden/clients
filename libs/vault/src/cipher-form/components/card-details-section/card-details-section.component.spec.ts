import { CommonModule } from "@angular/common";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";

import { EventCollectionService } from "@bitwarden/common/dirt/event-logs";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { CipherFormContainer } from "../../cipher-form-container";

import { CardDetailsSectionComponent } from "./card-details-section.component";

describe("CardDetailsSectionComponent", () => {
  let component: CardDetailsSectionComponent;
  let fixture: ComponentFixture<CardDetailsSectionComponent>;
  let cipherFormProvider: MockProxy<CipherFormContainer>;
  let registerChildFormSpy: jest.SpyInstance;
  let patchCipherSpy: jest.SpyInstance;

  const getInitialCipherView = jest.fn((): any => null);

  beforeEach(async () => {
    cipherFormProvider = mock<CipherFormContainer>({ getInitialCipherView });
    registerChildFormSpy = jest.spyOn(cipherFormProvider, "registerChildForm");
    patchCipherSpy = jest.spyOn(cipherFormProvider, "patchCipher");

    await TestBed.configureTestingModule({
      imports: [CardDetailsSectionComponent, CommonModule, ReactiveFormsModule],
      providers: [
        { provide: EventCollectionService, useValue: mock<EventCollectionService>() },
        { provide: CipherFormContainer, useValue: cipherFormProvider },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(CardDetailsSectionComponent);
    component = fixture.componentInstance;
    component.cardDetailsForm.reset({
      cardholderName: null,
      number: null,
      brand: null,
      expMonth: null,
      expYear: null,
      code: null,
    });
    fixture.detectChanges();
  });

  it("registers `cardDetailsForm` with `CipherFormContainer`", () => {
    expect(registerChildFormSpy).toHaveBeenCalledWith("cardDetails", component.cardDetailsForm);
  });

  it("patches `cardDetailsForm` changes to cipherFormContainer", () => {
    component.cardDetailsForm.patchValue({
      cardholderName: "Ron Burgundy",
      number: "4242 4242 4242 4242",
    });

    const cardView = new CardView();
    cardView.cardholderName = "Ron Burgundy";
    cardView.number = "4242 4242 4242 4242";
    cardView.brand = "Visa";
    cardView.expMonth = "";
    cardView.code = "";
    cardView.expYear = "";

    expect(patchCipherSpy).toHaveBeenCalled();
    const patchFn = patchCipherSpy.mock.lastCall[0];

    const updateCipher = patchFn(new CipherView());
    expect(updateCipher.card).toEqual(cardView);
  });

  it("it converts the year integer to a string", () => {
    component.cardDetailsForm.patchValue({
      expYear: 2022,
    });

    const cardView = new CardView();
    cardView.cardholderName = "";
    cardView.number = "";
    cardView.expMonth = "";
    cardView.code = "";
    cardView.brand = "";
    cardView.expYear = "2022";

    expect(patchCipherSpy).toHaveBeenCalled();
    const patchFn = patchCipherSpy.mock.lastCall[0];

    const updatedCipher = patchFn(new CipherView());
    expect(updatedCipher.card).toEqual(cardView);
  });

  it('disables `cardDetailsForm` when "disabled" is true', () => {
    component.disabled = true;

    component.ngOnInit();

    expect(component.cardDetailsForm.disabled).toBe(true);
  });

  it("initializes `cardDetailsForm` from `getInitialCipherValue`", () => {
    const cardholderName = "Ron Burgundy";
    const number = "4242 4242 4242 4242";
    const code = "619";
    const brand = "Maestro";
    const expMonth = "5";
    const expYear = "2028";

    const cardView = new CardView();
    cardView.cardholderName = cardholderName;
    cardView.number = number;
    cardView.code = code;
    cardView.brand = brand;
    cardView.expMonth = expMonth;
    cardView.expYear = expYear;

    getInitialCipherView.mockReturnValueOnce({ card: cardView });

    component.ngOnInit();

    expect(component.cardDetailsForm.value).toEqual({
      cardholderName,
      number,
      code,
      brand,
      expMonth,
      expYear,
    });
  });

  it("sets brand based on number changes", () => {
    const numberInput = fixture.debugElement.query(By.css('input[formControlName="number"]'));
    numberInput.nativeElement.value = "4111 1111 1111 1111";
    numberInput.nativeElement.dispatchEvent(new Event("input"));

    expect(component.cardDetailsForm.controls.brand.value).toBe("Visa");
  });

  describe("resetting an auto-detected brand", () => {
    const typeNumber = (value: string) => {
      const numberInput = fixture.debugElement.query(By.css('input[formControlName="number"]'));
      numberInput.nativeElement.value = value;
      numberInput.nativeElement.dispatchEvent(new Event("input"));
    };

    it("clears the auto-detected brand when the number is cleared", () => {
      typeNumber("4111 1111 1111 1111");
      expect(component.cardDetailsForm.controls.brand.value).toBe("Visa");

      typeNumber("");

      expect(component.cardDetailsForm.controls.brand.value).toBe("");
    });

    it("clears the auto-detected brand when the number no longer matches a brand", () => {
      typeNumber("4111 1111 1111 1111");
      expect(component.cardDetailsForm.controls.brand.value).toBe("Visa");

      typeNumber("9999");

      expect(component.cardDetailsForm.controls.brand.value).toBe("");
    });

    it("keeps a manually selected brand when the number matches no brand", () => {
      component.cardDetailsForm.controls.brand.setValue("Amex");

      typeNumber("9999");

      expect(component.cardDetailsForm.controls.brand.value).toBe("Amex");
    });

    it("keeps a brand selected manually after auto-detection when the number is cleared", () => {
      typeNumber("4111 1111 1111 1111");
      component.cardDetailsForm.controls.brand.setValue("Other");

      typeNumber("");

      expect(component.cardDetailsForm.controls.brand.value).toBe("Other");
    });

    it("keeps the stored brand of an existing card", () => {
      const existingCard = new CardView();
      existingCard.number = "4111 1111 1111 1111";
      existingCard.brand = "Other";

      getInitialCipherView.mockReturnValueOnce({ card: existingCard });

      component.ngOnInit();

      expect(component.cardDetailsForm.controls.brand.value).toBe("Other");

      typeNumber("");

      expect(component.cardDetailsForm.controls.brand.value).toBe("Other");
    });
  });

  it('displays brand heading text when "brand" is not "Other"', () => {
    component.cardDetailsForm.patchValue({
      brand: "Visa",
    });

    fixture.detectChanges();

    const heading = fixture.debugElement.query(By.css("h2"));

    expect(heading.nativeElement.textContent.trim()).toBe("cardBrandDetails");

    component.cardDetailsForm.patchValue({
      brand: "Other",
    });

    fixture.detectChanges();

    expect(heading.nativeElement.textContent.trim()).toBe("cardDetails");
  });

  it("initializes `cardDetailsForm` from `initialValues` when provided and editing existing cipher", () => {
    const initialCardholderName = "New Name";
    const initialBrand = "Amex";

    (cipherFormProvider as any).config = {
      initialValues: {
        cardholderName: initialCardholderName,
        brand: initialBrand,
      },
    };

    const existingCard = new CardView();
    existingCard.cardholderName = "Old Name";
    existingCard.brand = "Visa";

    getInitialCipherView.mockReturnValueOnce({ card: existingCard });

    component.ngOnInit();

    expect(component.cardDetailsForm.value.cardholderName).toBe(initialCardholderName);
    expect(component.cardDetailsForm.value.brand).toBe(initialBrand);
  });
});
