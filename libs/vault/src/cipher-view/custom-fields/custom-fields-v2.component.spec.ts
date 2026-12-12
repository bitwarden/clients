import { SimpleChanges } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { EventCollectionService } from "@bitwarden/common/dirt/event-logs";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { IdentityView } from "@bitwarden/common/vault/models/view/identity.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { CopyClickDirective, ToastService } from "@bitwarden/components";

import { CustomFieldV2Component } from "./custom-fields-v2.component";

describe("CustomFieldV2Component", () => {
  let component: CustomFieldV2Component;
  let fixture: ComponentFixture<CustomFieldV2Component>;
  const premium$ = new BehaviorSubject(true);

  const currentCipher = new CipherView();
  currentCipher.type = CipherType.Login;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: EventCollectionService, useValue: mock<EventCollectionService>() },
        {
          provide: AccountService,
          useValue: { activeAccount$: of({ id: "user-id" }) },
        },
        {
          provide: BillingAccountProfileStateService,
          useValue: {
            hasPremiumFromAnySource$: () => premium$,
          },
        },
        {
          provide: TotpService,
          useValue: {
            getCode$: () => of({ code: "123456", period: 30 }),
          },
        },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CustomFieldV2Component);
    component = fixture.componentInstance;
    component.cipher = currentCipher;
    currentCipher.fields = [];
    currentCipher.organizationUseTotp = false;
    premium$.next(true);
    fixture.detectChanges();
  });

  it("updates fieldOptions on cipher change", () => {
    component.ngOnChanges({
      cipher: {
        currentValue: currentCipher,
        previousValue: null,
        firstChange: true,
        isFirstChange: () => true,
      },
    } as SimpleChanges);

    expect(component.fieldOptions).toEqual(LoginView.prototype.linkedFieldOptions);

    const newCipher = new CipherView();
    newCipher.type = CipherType.Identity;

    component.cipher = newCipher;
    component.ngOnChanges({
      cipher: {
        currentValue: newCipher,
        previousValue: currentCipher,
        firstChange: false,
        isFirstChange: () => false,
      },
    } as SimpleChanges);
    fixture.detectChanges();

    expect(component.fieldOptions).toEqual(IdentityView.prototype.linkedFieldOptions);
  });

  const setField = (type: FieldType, value: string, name = "Authenticator") => {
    const field = new FieldView();
    field.type = type;
    field.name = name;
    field.value = value;
    currentCipher.type = CipherType.Login;
    currentCipher.fields = [field];
    fixture.componentRef.setInput("cipher", currentCipher);
    fixture.detectChanges();
  };

  it("renders an allowed otpauth hidden field as a TOTP row and copies the code", async () => {
    currentCipher.organizationUseTotp = true;
    setField(FieldType.Hidden, "  OTPAUTH://TOTP/example?secret=JBSWY3DPEHPK3PXP  ");
    await fixture.whenStable();
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector("[data-testid='custom-field-totp']");
    expect(input.value).toBe("123 456");
    expect(input.value).not.toContain("otpauth");

    const copyButton = fixture.debugElement.query(By.css("[data-testid='copy-custom-field-totp']"));
    expect(copyButton.injector.get(CopyClickDirective).valueToCopy()).toBe("123456");
  });

  it("keeps plain text containing otpauth as a regular text field", () => {
    setField(FieldType.Text, "See otpauth://totp/example in the documentation");

    expect(fixture.nativeElement.querySelector("[data-testid='custom-field-totp']")).toBeNull();
    expect(fixture.nativeElement.querySelector("textarea").value).toBe(
      "See otpauth://totp/example in the documentation",
    );
  });

  it("keeps HOTP URIs as regular fields", () => {
    setField(FieldType.Hidden, "otpauth://hotp/example?secret=JBSWY3DPEHPK3PXP");

    expect(fixture.nativeElement.querySelector("[data-testid='custom-field-totp']")).toBeNull();
    expect(fixture.nativeElement.querySelector("input[type='password']").value).toContain(
      "otpauth://hotp",
    );
  });

  it("keeps a TOTP URI as a regular field for a non-premium user", () => {
    premium$.next(false);
    setField(FieldType.Text, "otpauth://totp/example?secret=JBSWY3DPEHPK3PXP");

    expect(fixture.nativeElement.querySelector("[data-testid='custom-field-totp']")).toBeNull();
    expect(fixture.nativeElement.querySelector("textarea").value).toContain("otpauth://totp");
  });
});
