import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import {
  EmergencyAccessService,
  EmergencyAccessStatusType,
  EmergencyAccessTakeoverDialogComponent,
  EmergencyAccessTakeoverDialogResultType,
  EmergencyAccessType,
  GrantorEmergencyAccess,
} from "@bitwarden/angular/auth/emergency-access";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService, ToastService } from "@bitwarden/components";

import { SettingsEmergencyAccessGranteeComponent } from "./settings-emergency-access-grantee.component";
import { SettingsEmergencyAccessVaultDialogComponent } from "./settings-emergency-access-vault-dialog.component";

const userId = "user-id" as UserId;

function grantor(partial: Partial<GrantorEmergencyAccess>): GrantorEmergencyAccess {
  return new GrantorEmergencyAccess({
    id: "ea-1",
    grantorId: "grantor-1",
    email: "grantor@example.com",
    name: "Grantor",
    type: EmergencyAccessType.View,
    status: EmergencyAccessStatusType.Confirmed,
    waitTimeDays: 7,
    ...partial,
  });
}

describe("SettingsEmergencyAccessGranteeComponent", () => {
  let fixture: ComponentFixture<SettingsEmergencyAccessGranteeComponent>;
  let component: SettingsEmergencyAccessGranteeComponent;
  let emergencyAccessService: MockProxy<EmergencyAccessService>;
  let policyService: MockProxy<PolicyService>;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let validationService: MockProxy<ValidationService>;
  let logService: MockProxy<LogService>;
  let policyApplies$: BehaviorSubject<boolean>;

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  async function create() {
    fixture = TestBed.createComponent(SettingsEmergencyAccessGranteeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Calls a protected template handler, as a click in the row menu would. */
  async function call(method: string, ...args: unknown[]) {
    await (component as any)[method](...args);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    emergencyAccessService = mock<EmergencyAccessService>();
    policyService = mock<PolicyService>();
    dialogService = mock<DialogService>();
    toastService = mock<ToastService>();
    validationService = mock<ValidationService>();
    logService = mock<LogService>();
    policyApplies$ = new BehaviorSubject<boolean>(false);

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    policyService.policyAppliesToUser$.mockImplementation((type: PolicyType) =>
      type === PolicyType.AutomaticUserConfirmation ? policyApplies$ : of(false),
    );
    emergencyAccessService.getEmergencyAccessGranted.mockResolvedValue([
      grantor({ id: "ea-1", status: EmergencyAccessStatusType.Confirmed }),
      grantor({
        id: "ea-2",
        email: "approved@example.com",
        status: EmergencyAccessStatusType.RecoveryApproved,
        type: EmergencyAccessType.Takeover,
      }),
    ]);

    await TestBed.configureTestingModule({
      imports: [SettingsEmergencyAccessGranteeComponent],
      providers: [
        { provide: EmergencyAccessService, useValue: emergencyAccessService },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: PolicyService, useValue: policyService },
        { provide: DialogService, useValue: dialogService },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: ValidationService, useValue: validationService },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("renders the group header, segmented card and row id", async () => {
    await create();

    expect(component.available()).toBe(true);
    const group = query("[role='group']");
    expect(group?.getAttribute("aria-labelledby")).toBe("settings-emergency-access-grantee-header");
    expect(query("h3#settings-emergency-access-grantee-header")).not.toBeNull();
    expect(query("bit-card-segmented")).not.toBeNull();
    expect(query("#settings-row-emergencyAccessGrantee")).not.toBeNull();
  });

  it("lists grantors with their status and access level", async () => {
    await create();

    const rows = fixture.nativeElement.querySelectorAll(
      "[data-testid='settings-emergency-access-grantee-contact']",
    );
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain("grantor@example.com");
    expect(rows[0].textContent).toContain("emergencyAccessViewAccessVfo1");
    expect(rows[1].textContent).toContain("emergencyAccessRecoveryApproved");
    expect(rows[1].textContent).toContain("emergencyAccessTakeoverAccessVfo1");
  });

  it("shows the empty state", async () => {
    emergencyAccessService.getEmergencyAccessGranted.mockResolvedValue([]);
    await create();

    expect(query("[data-testid='settings-emergency-access-grantee-empty']")).not.toBeNull();
  });

  it("hides the card when the auto-confirm policy blocks emergency access", async () => {
    policyApplies$.next(true);
    await create();

    expect(component.available()).toBe(false);
    expect(query("[role='group']")).toBeNull();
    expect(emergencyAccessService.getEmergencyAccessGranted).not.toHaveBeenCalled();
  });

  it("shows an error when loading fails", async () => {
    emergencyAccessService.getEmergencyAccessGranted.mockRejectedValue(new Error("boom"));
    await create();

    expect(query("[data-testid='settings-emergency-access-grantee-error']")).not.toBeNull();
    expect(query("#settings-emergency-access-grantee_button_retry")).not.toBeNull();
  });

  it("asks before requesting access and updates the status", async () => {
    dialogService.openSimpleDialog.mockResolvedValue(false);
    await create();

    await call("requestAccess", grantor({ id: "ea-1" }));
    expect(emergencyAccessService.requestAccess).not.toHaveBeenCalled();
    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        content: { key: "requestAccessConfirmation", placeholders: ["7"] },
      }),
    );

    dialogService.openSimpleDialog.mockResolvedValue(true);
    await call("requestAccess", grantor({ id: "ea-1" }));

    expect(emergencyAccessService.requestAccess).toHaveBeenCalledWith("ea-1");
    expect(fixture.nativeElement.textContent).toContain("emergencyAccessRecoveryInitiated");
  });

  it("opens the shared takeover dialog and reports success", async () => {
    const open = jest.spyOn(EmergencyAccessTakeoverDialogComponent, "open").mockReturnValue({
      closed: of(EmergencyAccessTakeoverDialogResultType.Done),
    } as DialogRef<EmergencyAccessTakeoverDialogResultType> as any);
    await create();

    await call(
      "takeover",
      grantor({ id: "ea-2", status: EmergencyAccessStatusType.RecoveryApproved }),
    );

    expect(open).toHaveBeenCalledWith(dialogService, {
      data: {
        grantorName: "Grantor",
        grantorEmail: "grantor@example.com",
        emergencyAccessId: "ea-2",
      },
    });
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "passwordResetFor" }),
    );
  });

  it("refuses takeover when grantor details are missing", async () => {
    const open = jest.spyOn(EmergencyAccessTakeoverDialogComponent, "open");
    await create();

    await call("takeover", grantor({ id: "ea-2", email: undefined }));

    expect(open).not.toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error", message: "grantorDetailsNotFound" }),
    );
  });

  it("opens the in-app vault dialog for view access", async () => {
    const open = jest
      .spyOn(SettingsEmergencyAccessVaultDialogComponent, "open")
      .mockReturnValue(undefined as any);
    await create();

    await call("viewVault", grantor({ id: "ea-1" }));

    expect(open).toHaveBeenCalledWith(dialogService, {
      emergencyAccessId: "ea-1",
      grantorName: "Grantor",
    });
  });

  it("requires a confirmation before removing a grantor", async () => {
    dialogService.openSimpleDialog.mockResolvedValue(false);
    await create();

    await call("remove", grantor({ id: "ea-1" }));
    expect(emergencyAccessService.delete).not.toHaveBeenCalled();

    dialogService.openSimpleDialog.mockResolvedValue(true);
    await call("remove", grantor({ id: "ea-1" }));
    expect(emergencyAccessService.delete).toHaveBeenCalledWith("ea-1");
    expect(
      fixture.nativeElement.querySelectorAll(
        "[data-testid='settings-emergency-access-grantee-contact']",
      ).length,
    ).toBe(1);
  });

  it("surfaces server errors from actions", async () => {
    const error = new Error("server");
    dialogService.openSimpleDialog.mockResolvedValue(true);
    emergencyAccessService.requestAccess.mockRejectedValue(error);
    await create();

    await call("requestAccess", grantor({ id: "ea-1" }));

    expect(validationService.showError).toHaveBeenCalledWith(error);
  });
});
