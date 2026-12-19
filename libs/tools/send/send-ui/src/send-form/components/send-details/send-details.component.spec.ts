import { DatePipe } from "@angular/common";
import { signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ReactiveFormsModule } from "@angular/forms";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  asDatePreset,
  isDatePreset,
  SendDeletionDatePreset,
} from "@bitwarden/common/tools/models/send-deletion-date-preset";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { DialogService, ToastService } from "@bitwarden/components";
import { CredentialGeneratorService } from "@bitwarden/generator-core";
import { LogService } from "@bitwarden/logging";

import { SendPolicyService } from "../../../services/send-policy.service";
import { SendFormGenerationService } from "../../abstractions/send-form-generation.service";
import { SendFormService } from "../../abstractions/send-form.service";
import { SendFormContainer } from "../../send-form-container";

import { SendDetailsComponent } from "./send-details.component";

describe("SendDetails SendDeletionDatePreset utilities", () => {
  it("accepts all defined numeric presets", () => {
    const presets: Array<any> = [
      SendDeletionDatePreset.OneHour,
      SendDeletionDatePreset.OneDay,
      SendDeletionDatePreset.TwoDays,
      SendDeletionDatePreset.ThreeDays,
      SendDeletionDatePreset.SevenDays,
      SendDeletionDatePreset.FourteenDays,
      SendDeletionDatePreset.ThirtyDays,
    ];
    presets.forEach((p) => {
      expect(isDatePreset(p)).toBe(true);
      expect(asDatePreset(p)).toBe(p);
    });
  });

  it("rejects invalid numbers and non-numeric values", () => {
    const invalid: Array<any> = [5, -1, 0.5, 0, 9999, "never", "foo", null, undefined, {}, []];
    invalid.forEach((v) => {
      expect(isDatePreset(v)).toBe(false);
      expect(asDatePreset(v)).toBeUndefined();
    });
  });
});

describe("SendDetailsComponent", () => {
  let component: SendDetailsComponent;
  let fixture: ComponentFixture<SendDetailsComponent>;
  const mockSendFormContainer = mock<SendFormContainer>();
  const mockI18nService = mock<I18nService>();
  const mockConfigService = mock<ConfigService>();
  const mockAccountService = mock<AccountService>();
  const mockBillingStateService = mock<BillingAccountProfileStateService>();
  const mockGeneratorService = mock<CredentialGeneratorService>();
  const mockSendApiService = mock<SendApiService>();
  const mockEnvironmentService = mock<EnvironmentService>();
  const mockSendFormService = mock<SendFormService>();
  const mockPolicyService = mock<PolicyService>();

  beforeEach(async () => {
    mockEnvironmentService.environment$ = of({
      getSendUrl: () => "https://send.bitwarden.com/",
    } as any);
    mockAccountService.activeAccount$ = of({ id: "userId" } as Account);
    mockConfigService.getFeatureFlag$.mockReturnValue(of(false));
    mockPolicyService.policiesByType$.mockReturnValue(of([]));
    mockPolicyService.policyAppliesToUser$.mockReturnValue(of(false));
    mockBillingStateService.hasPremiumFromAnySource$.mockReturnValue(of(true));
    mockI18nService.t.mockImplementation((k) => k);

    await TestBed.configureTestingModule({
      imports: [SendDetailsComponent, ReactiveFormsModule],
      providers: [
        { provide: SendFormContainer, useValue: mockSendFormContainer },
        { provide: I18nService, useValue: mockI18nService },
        { provide: DatePipe, useValue: new DatePipe("en-US") },
        { provide: EnvironmentService, useValue: mockEnvironmentService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: AccountService, useValue: mockAccountService },
        { provide: BillingAccountProfileStateService, useValue: mockBillingStateService },
        { provide: CredentialGeneratorService, useValue: mockGeneratorService },
        { provide: SendApiService, useValue: mockSendApiService },
        { provide: PolicyService, useValue: mockPolicyService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: SendFormService, useValue: mockSendFormService },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: SendFormGenerationService, useValue: mock<SendFormGenerationService>() },
        { provide: OrganizationService, useValue: mock<OrganizationService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SendDetailsComponent);
    component = fixture.componentInstance;
    mockSendFormService.sendFormConfig = {
      areSendsAllowed: true,
      mode: "add",
      sendType: SendType.Text,
    };
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  describe("canRemoveAuth", () => {
    const originalSendView = mockSendFormService.originalSendView;

    afterEach(() => {
      (mockSendFormService as any).originalSendView = originalSendView;
    });

    function canRemoveAuth(sendAuthRequired: boolean, sendDisabled: boolean) {
      (TestBed.inject(SendPolicyService) as any).sendAuthRequired$ = of(sendAuthRequired);
      const send = new SendView();
      send.authType = AuthType.Password;
      send.deletionDate = new Date("2030-01-01T12:00:00Z");
      send.disabled = sendDisabled;
      (mockSendFormService as any).originalSendView = signal(send);

      return TestBed.createComponent(SendDetailsComponent).componentInstance["canRemoveAuth"]();
    }

    it("allows removing authentication when policy doesn't require it", () => {
      expect(canRemoveAuth(false, false)).toBe(true);
    });

    it("does not allow removing authentication when policy requires it", () => {
      expect(canRemoveAuth(true, false)).toBe(false);
    });

    it("does not allow removing authentication from a Send that doesn't comply with policy", () => {
      expect(canRemoveAuth(false, true)).toBe(false);
    });
  });

  it("should initialize authType to None if no password or emails", () => {
    expect(component.sendDetailsForm.value.authType).toBe(AuthType.None);
  });

  it("should toggle validation based on authType", () => {
    const emailsControl = component.sendDetailsForm.get("emails");
    const passwordControl = component.sendDetailsForm.get("password");

    // Default
    expect(emailsControl?.validator).toBeNull();
    expect(passwordControl?.validator).toBeNull();

    // Select Email
    component.sendDetailsForm.patchValue({ authType: AuthType.Email });
    expect(emailsControl?.validator).not.toBeNull();
    expect(passwordControl?.validator).toBeNull();

    // Select Password
    component.sendDetailsForm.patchValue({ authType: AuthType.Password });
    expect(passwordControl?.validator).not.toBeNull();
    expect(emailsControl?.validator).toBeNull();

    // Select None
    component.sendDetailsForm.patchValue({ authType: AuthType.None });
    expect(emailsControl?.validator).toBeNull();
    expect(passwordControl?.validator).toBeNull();
  });

  it("should show required error when emails are cleared while authType is Email", () => {
    // Set authType to Email with valid emails
    component.sendDetailsForm.patchValue({
      authType: AuthType.Email,
      emails: "test@example.com",
    });
    expect(component.sendDetailsForm.get("emails")?.valid).toBe(true);

    // Clear emails - should be invalid (required validator on emails)
    component.sendDetailsForm.patchValue({ emails: "" });
    expect(component.sendDetailsForm.get("emails")?.valid).toBe(false);
    expect(component.sendDetailsForm.get("emails")?.hasError("required")).toBe(true);
  });

  it("should show required error when emails contain only whitespace while authType is Email", () => {
    component.sendDetailsForm.patchValue({
      authType: AuthType.Email,
      emails: "   ,  ,  ",
    });
    expect(component.sendDetailsForm.get("emails")?.valid).toBe(false);
    expect(component.sendDetailsForm.get("emails")?.hasError("required")).toBe(true);
  });

  it("should block form submission when emails are cleared while authType is Email", () => {
    // Set up a send with email verification
    component.sendDetailsForm.patchValue({
      name: "Test Send",
      authType: AuthType.Email,
      emails: "user@example.com",
    });
    expect(component.sendDetailsForm.valid).toBe(true);

    // User clears emails field - form is now invalid
    component.sendDetailsForm.patchValue({ emails: "" });
    expect(component.sendDetailsForm.valid).toBe(false);
    expect(component.sendDetailsForm.get("emails")?.hasError("required")).toBe(true);
  });

  it("shows the existing deletion date with the unambiguous medium format", async () => {
    const send = new SendView();
    send.deletionDate = new Date(2025, 11, 10, 15, 4, 5);
    (mockSendFormService as any).updatedSendView = signal(send);
    mockSendFormService.sendFormConfig = {
      areSendsAllowed: true,
      mode: "edit",
      sendType: SendType.Text,
    } as any;

    const editComponent = TestBed.createComponent(SendDetailsComponent).componentInstance;
    await editComponent.ngOnInit();

    // "medium" renders e.g. "Dec 10, 2025, 3:04:05 PM"; "short" rendered the
    // ambiguous numeric "12/10/25, 3:04 PM" reported in #25607.
    expect(editComponent.datePresetOptions[0].label).toContain("Dec 10, 2025");
  });
});
