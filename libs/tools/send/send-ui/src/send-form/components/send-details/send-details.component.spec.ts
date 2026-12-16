import { DatePipe } from "@angular/common";
import { Provider, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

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
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DialogService, SelectComponent, ToastService } from "@bitwarden/components";
import { CredentialGeneratorService } from "@bitwarden/generator-core";
import { LogService } from "@bitwarden/logging";

import { SEND_SPECIFIC_PEOPLE_UPGRADE_ENABLED } from "../../../send-auth/specific-people-upgrade.token";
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
  const mockPremiumUpgradePromptService = mock<PremiumUpgradePromptService>();
  /** Whether the test client opts in to showing "Specific people" to free users. */
  let specificPeopleUpgradeEnabled = false;

  /** The providers every test uses; a test can filter one out to simulate a client without it. */
  const providers = (): Provider[] => [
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
    { provide: PremiumUpgradePromptService, useValue: mockPremiumUpgradePromptService },
    {
      provide: SEND_SPECIFIC_PEOPLE_UPGRADE_ENABLED,
      useFactory: () => specificPeopleUpgradeEnabled,
    },
  ];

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
      providers: providers(),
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

  describe("Specific people for free users", () => {
    /** Creates the component for a free or Premium user, in edit mode so the dropdown renders. */
    function createFor(hasPremium: boolean) {
      mockBillingStateService.hasPremiumFromAnySource$.mockReturnValue(of(hasPremium));
      const created = TestBed.createComponent(SendDetailsComponent);
      created.componentRef.setInput("editing", true);
      created.detectChanges();
      return created;
    }

    async function authTypeOptions(c: SendDetailsComponent): Promise<AuthType[]> {
      return (await firstValueFrom(c.availableAuthTypes$)).map((option) => option.value);
    }

    beforeEach(() => mockPremiumUpgradePromptService.promptForPremium.mockClear());

    it("renders on a client that doesn't provide the upgrade prompt, such as the browser extension's add/edit page", async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [SendDetailsComponent, ReactiveFormsModule],
        providers: providers().filter(
          (p) => (p as { provide?: unknown }).provide !== PremiumUpgradePromptService,
        ),
      }).compileComponents();

      const created = createFor(false);
      created.componentInstance.sendDetailsForm.controls.authType.setValue(AuthType.Password);

      expect(created.componentInstance).toBeTruthy();
    });

    describe("on a client that hasn't opted in", () => {
      it("hides Specific people from free users", async () => {
        const created = createFor(false);

        expect(await authTypeOptions(created.componentInstance)).not.toContain(AuthType.Email);
      });
    });

    describe("on a client that has opted in", () => {
      beforeAll(() => (specificPeopleUpgradeEnabled = true));
      afterAll(() => (specificPeopleUpgradeEnabled = false));

      it("shows Specific people to free users", async () => {
        const created = createFor(false);

        expect(await authTypeOptions(created.componentInstance)).toContain(AuthType.Email);
      });

      it("opens the upgrade dialog and keeps the previous choice when a free user picks it", () => {
        const created = createFor(false);
        const authType = created.componentInstance.sendDetailsForm.controls.authType;

        authType.setValue(AuthType.Email);

        expect(mockPremiumUpgradePromptService.promptForPremium).toHaveBeenCalledTimes(1);
        expect(authType.value).toBe(AuthType.None);
      });

      it("keeps showing the previous choice after a free user clicks the Specific people row", () => {
        const created = createFor(false);
        const authTypeSelect = created.debugElement
          .query(By.css("bit-select[formControlName=authType]"))
          .injector.get(SelectComponent);

        authTypeSelect.select().open();
        created.detectChanges();
        const specificPeople = Array.from(
          document.querySelectorAll<HTMLElement>(".ng-dropdown-panel .ng-option"),
        ).find((row) => row.textContent?.includes("specificPeople"));
        expect(specificPeople).toBeDefined();
        specificPeople!.click();
        created.detectChanges();

        expect(mockPremiumUpgradePromptService.promptForPremium).toHaveBeenCalledTimes(1);
        expect(created.componentInstance.sendDetailsForm.controls.authType.value).toBe(
          AuthType.None,
        );
        expect(
          created.nativeElement
            .querySelector("bit-select[formControlName=authType] [data-testid=bit-select-value]")
            ?.textContent?.trim(),
        ).toBe("noAuth");
      });

      it("keeps the typed password when a free user picks Specific people", () => {
        const created = createFor(false);
        const form = created.componentInstance.sendDetailsForm;
        form.controls.authType.setValue(AuthType.Password);
        form.controls.password.setValue("typed-password");

        form.controls.authType.setValue(AuthType.Email);

        expect(mockPremiumUpgradePromptService.promptForPremium).toHaveBeenCalledTimes(1);
        expect(form.controls.authType.value).toBe(AuthType.Password);
        expect(form.controls.password.value).toBe("typed-password");
      });

      describe("when the owner's Premium has lapsed on a Send that uses Specific people", () => {
        const originalSendView = mockSendFormService.originalSendView;
        const updatedSendView = mockSendFormService.updatedSendView;

        afterEach(() => {
          (mockSendFormService as any).originalSendView = originalSendView;
          (mockSendFormService as any).updatedSendView = updatedSendView;
        });

        it("keeps Specific people when the form loads the saved Send", () => {
          const send = new SendView();
          send.authType = AuthType.Email;
          send.emails = ["person@example.com"];
          send.deletionDate = new Date("2030-01-01T12:00:00Z");
          (mockSendFormService as any).originalSendView = signal(send);
          (mockSendFormService as any).updatedSendView = signal(send);
          mockBillingStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));

          // Not editing, so the form refills from the saved Send.
          const created = TestBed.createComponent(SendDetailsComponent);
          created.detectChanges();

          expect(created.componentInstance.sendDetailsForm.controls.authType.value).toBe(
            AuthType.Email,
          );
          expect(mockPremiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
        });
      });

      it("lets a Premium user pick Specific people", () => {
        const created = createFor(true);
        const authType = created.componentInstance.sendDetailsForm.controls.authType;

        authType.setValue(AuthType.Email);

        expect(mockPremiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
        expect(authType.value).toBe(AuthType.Email);
      });

      /** Opens the "Who can view" dropdown (not the deletion date one above it) and returns its rows. */
      function openWhoCanView(created: ComponentFixture<SendDetailsComponent>): HTMLElement[] {
        created.debugElement
          .query(By.css("bit-select[formControlName=authType]"))
          .injector.get(SelectComponent)
          .select()
          .open();
        created.detectChanges();
        return Array.from(document.querySelectorAll<HTMLElement>(".ng-dropdown-panel .ng-option"));
      }

      it("shows a Premium pill right after the Specific people label", () => {
        const rows = openWhoCanView(createFor(false));

        const specificPeople = rows.find((row) => row.textContent?.includes("specificPeople"));
        expect(specificPeople).toBeDefined();
        const pill = specificPeople!.querySelector("app-premium-pill");
        expect(pill).not.toBeNull();
        expect(pill!.textContent?.trim()).toBe("premium");
        // The pill directly follows the label element, rather than being pushed to the far end of
        // the row after the whole label column.
        const label = pill!.parentElement!.previousElementSibling;
        expect(label?.hasAttribute("bittypography")).toBe(true);
        expect(label?.textContent?.trim()).toBe("specificPeople");
        expect(
          rows
            .filter((row) => row !== specificPeople)
            .some((row) => row.querySelector("app-premium-pill")),
        ).toBe(false);
      });

      it("doesn't show the Premium pill to Premium users", () => {
        const rows = openWhoCanView(createFor(true));

        expect(rows.some((row) => row.querySelector("app-premium-pill"))).toBe(false);
      });
    });
  });
});
