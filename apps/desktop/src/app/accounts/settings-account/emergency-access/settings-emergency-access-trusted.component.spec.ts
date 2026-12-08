import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import {
  EmergencyAccessAddEditComponent,
  EmergencyAccessAddEditDialogResult,
  EmergencyAccessConfirmComponent,
  EmergencyAccessConfirmDialogResult,
  EmergencyAccessService,
  EmergencyAccessStatusType,
  EmergencyAccessType,
  GranteeEmergencyAccess,
} from "@bitwarden/angular/auth/emergency-access";
import { PremiumBadgeComponent } from "@bitwarden/angular/billing/components/premium-badge";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationManagementPreferencesService } from "@bitwarden/common/admin-console/abstractions/organization-management-preferences/organization-management-preferences.service";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService, ToastService } from "@bitwarden/components";

import { SettingsEmergencyAccessTrustedComponent } from "./settings-emergency-access-trusted.component";

@Component({
  selector: "app-premium-badge",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class PremiumBadgeStubComponent {}

const userId = "user-id" as UserId;

function contact(partial: Partial<GranteeEmergencyAccess>): GranteeEmergencyAccess {
  return new GranteeEmergencyAccess({
    id: "ea-1",
    granteeId: "grantee-1",
    email: "contact@example.com",
    name: "Contact",
    type: EmergencyAccessType.View,
    status: EmergencyAccessStatusType.Confirmed,
    waitTimeDays: 7,
    ...partial,
  });
}

function dialogRefClosing<R>(result: R | undefined): DialogRef<R> {
  return { closed: of(result) } as DialogRef<R>;
}

describe("SettingsEmergencyAccessTrustedComponent", () => {
  let fixture: ComponentFixture<SettingsEmergencyAccessTrustedComponent>;
  let component: SettingsEmergencyAccessTrustedComponent;
  let emergencyAccessService: MockProxy<EmergencyAccessService>;
  let apiService: MockProxy<ApiService>;
  let policyService: MockProxy<PolicyService>;
  let organizationService: MockProxy<OrganizationService>;
  let billingService: MockProxy<BillingAccountProfileStateService>;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let validationService: MockProxy<ValidationService>;
  let logService: MockProxy<LogService>;
  let autoConfirm$: BehaviorSubject<boolean>;
  let policyApplies$: BehaviorSubject<boolean>;
  let premium$: BehaviorSubject<boolean>;

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  async function create() {
    fixture = TestBed.createComponent(SettingsEmergencyAccessTrustedComponent);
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

  let originalIpc: unknown;
  let platformFlags: { isMacAppStore: boolean; isWindowsStore: boolean };

  beforeEach(async () => {
    originalIpc = (global as any).ipc;
    platformFlags = { isMacAppStore: false, isWindowsStore: false };
    (global as any).ipc = { platform: platformFlags };
    emergencyAccessService = mock<EmergencyAccessService>();
    apiService = mock<ApiService>();
    policyService = mock<PolicyService>();
    organizationService = mock<OrganizationService>();
    billingService = mock<BillingAccountProfileStateService>();
    dialogService = mock<DialogService>();
    toastService = mock<ToastService>();
    validationService = mock<ValidationService>();
    logService = mock<LogService>();
    autoConfirm$ = new BehaviorSubject<boolean>(false);
    policyApplies$ = new BehaviorSubject<boolean>(false);
    premium$ = new BehaviorSubject<boolean>(true);

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    const preferences = {
      autoConfirmFingerPrints: { state$: autoConfirm$, set: jest.fn() },
    } as unknown as OrganizationManagementPreferencesService;

    policyService.policyAppliesToUser$.mockImplementation((type: PolicyType) =>
      type === PolicyType.AutomaticUserConfirmation ? policyApplies$ : of(false),
    );
    billingService.hasPremiumFromAnySource$.mockReturnValue(premium$);
    organizationService.organizations$.mockReturnValue(of([]));
    emergencyAccessService.getEmergencyAccessTrusted.mockResolvedValue([
      contact({ id: "ea-1", status: EmergencyAccessStatusType.Invited }),
      contact({
        id: "ea-2",
        email: "second@example.com",
        status: EmergencyAccessStatusType.Accepted,
        type: EmergencyAccessType.Takeover,
      }),
    ]);

    await TestBed.configureTestingModule({
      imports: [SettingsEmergencyAccessTrustedComponent],
      providers: [
        { provide: EmergencyAccessService, useValue: emergencyAccessService },
        { provide: ApiService, useValue: apiService },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: PolicyService, useValue: policyService },
        { provide: OrganizationService, useValue: organizationService },
        { provide: OrganizationManagementPreferencesService, useValue: preferences },
        { provide: BillingAccountProfileStateService, useValue: billingService },
        { provide: DialogService, useValue: dialogService },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: ValidationService, useValue: validationService },
      ],
    })
      .overrideComponent(SettingsEmergencyAccessTrustedComponent, {
        remove: { imports: [PremiumBadgeComponent] },
        add: { imports: [PremiumBadgeStubComponent] },
      })
      .compileComponents();
  });

  afterEach(() => {
    (global as any).ipc = originalIpc;
    jest.restoreAllMocks();
  });

  it("shows the premium badge in regular builds", async () => {
    await create();

    expect(query("app-premium-badge")).not.toBeNull();
  });

  it.each(["isMacAppStore", "isWindowsStore"] as const)(
    "hides the premium badge in store builds (%s)",
    async (flag) => {
      platformFlags[flag] = true;
      await create();

      expect(query("app-premium-badge")).toBeNull();
    },
  );

  it("renders the group header, segmented card and row id", async () => {
    await create();

    expect(component.available()).toBe(true);
    const group = query("[role='group']");
    expect(group?.getAttribute("aria-labelledby")).toBe("settings-emergency-access-trusted-header");
    expect(query("h3#settings-emergency-access-trusted-header")).not.toBeNull();
    expect(query("bit-card-segmented")).not.toBeNull();
    expect(query("#settings-row-emergencyAccessTrusted")).not.toBeNull();
  });

  it("lists trusted contacts with their status", async () => {
    await create();

    const rows = fixture.nativeElement.querySelectorAll(
      "[data-testid='settings-emergency-access-trusted-contact']",
    );
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain("contact@example.com");
    expect(rows[0].textContent).toContain("invited");
    expect(rows[1].textContent).toContain("needsConfirmation");
    expect(rows[1].textContent).toContain("emergencyAccessTakeoverAccessVfo1");
  });

  it("shows the empty state when there are no contacts", async () => {
    emergencyAccessService.getEmergencyAccessTrusted.mockResolvedValue([]);
    await create();

    expect(query("[data-testid='settings-emergency-access-trusted-empty']")).not.toBeNull();
  });

  it("hides the card and skips loading when the auto-confirm policy blocks emergency access", async () => {
    policyApplies$.next(true);
    await create();

    expect(component.available()).toBe(false);
    expect(query("[role='group']")).toBeNull();
    expect(emergencyAccessService.getEmergencyAccessTrusted).not.toHaveBeenCalled();
  });

  it("shows an error with retry when loading fails", async () => {
    emergencyAccessService.getEmergencyAccessTrusted.mockRejectedValueOnce(new Error("boom"));
    await create();

    expect(query("[data-testid='settings-emergency-access-trusted-error']")).not.toBeNull();
    expect(logService.error).toHaveBeenCalled();

    (query("#settings-emergency-access-trusted_button_retry") as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(query("[data-testid='settings-emergency-access-trusted-error']")).toBeNull();
    expect(emergencyAccessService.getEmergencyAccessTrusted).toHaveBeenCalledTimes(2);
  });

  it("disables adding a contact without premium and does not open the dialog", async () => {
    premium$.next(false);
    const open = jest.spyOn(EmergencyAccessAddEditComponent, "open");
    await create();

    const add = query("#settings-emergency-access-trusted_button_add") as HTMLButtonElement;
    expect(add.getAttribute("aria-disabled")).toBe("true");
    await call("invite");
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the shared invite dialog with premium and reloads after saving", async () => {
    const open = jest
      .spyOn(EmergencyAccessAddEditComponent, "open")
      .mockReturnValue(dialogRefClosing(EmergencyAccessAddEditDialogResult.Saved) as any);
    await create();

    await call("invite");

    expect(open).toHaveBeenCalledWith(dialogService, {
      data: { name: null, emergencyAccessId: null, readOnly: false, simplified: true },
    });
    expect(emergencyAccessService.getEmergencyAccessTrusted).toHaveBeenCalledTimes(2);
  });

  it("shows the organization owner warning", async () => {
    organizationService.organizations$.mockReturnValue(of([{ isOwner: true } as Organization]));
    await create();

    expect(query("[data-testid='settings-emergency-access-owner-warning']")).not.toBeNull();
  });

  it("requires a confirmation before removing a contact", async () => {
    dialogService.openSimpleDialog.mockResolvedValue(false);
    await create();

    await call("remove", contact({ id: "ea-1" }));

    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
      expect.objectContaining({ content: { key: "removeUserConfirmation" }, type: "warning" }),
    );
    expect(emergencyAccessService.delete).not.toHaveBeenCalled();
  });

  it("removes a contact after confirmation", async () => {
    dialogService.openSimpleDialog.mockResolvedValue(true);
    await create();

    await call("remove", contact({ id: "ea-1" }));

    expect(emergencyAccessService.delete).toHaveBeenCalledWith("ea-1");
    expect(
      fixture.nativeElement.querySelectorAll(
        "[data-testid='settings-emergency-access-trusted-contact']",
      ).length,
    ).toBe(1);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "removedUserId" }),
    );
  });

  it("removes a contact when the edit dialog returns Deleted, after confirmation", async () => {
    jest
      .spyOn(EmergencyAccessAddEditComponent, "open")
      .mockReturnValue(dialogRefClosing(EmergencyAccessAddEditDialogResult.Deleted) as any);
    dialogService.openSimpleDialog.mockResolvedValue(true);
    await create();

    await call("edit", contact({ id: "ea-1" }));

    expect(dialogService.openSimpleDialog).toHaveBeenCalled();
    expect(emergencyAccessService.delete).toHaveBeenCalledWith("ea-1");
  });

  it("verifies the fingerprint before confirming a contact", async () => {
    apiService.getUserPublicKey.mockResolvedValue({ publicKey: "AAAA" } as any);
    const open = jest
      .spyOn(EmergencyAccessConfirmComponent, "open")
      .mockReturnValue(dialogRefClosing(EmergencyAccessConfirmDialogResult.Confirmed) as any);
    await create();

    await call("confirm", contact({ id: "ea-2", status: EmergencyAccessStatusType.Accepted }));

    expect(open).toHaveBeenCalled();
    expect(emergencyAccessService.confirm).toHaveBeenCalledWith(
      "ea-2",
      "grantee-1",
      expect.any(Uint8Array),
      userId,
    );
    expect(fixture.nativeElement.textContent).not.toContain("needsConfirmation");
  });

  it("does not confirm when the fingerprint dialog is dismissed", async () => {
    apiService.getUserPublicKey.mockResolvedValue({ publicKey: "AAAA" } as any);
    jest
      .spyOn(EmergencyAccessConfirmComponent, "open")
      .mockReturnValue(dialogRefClosing(undefined) as any);
    await create();

    await call("confirm", contact({ id: "ea-2", status: EmergencyAccessStatusType.Accepted }));

    expect(emergencyAccessService.confirm).not.toHaveBeenCalled();
  });

  it("skips the fingerprint dialog when auto-confirm is enabled", async () => {
    autoConfirm$.next(true);
    apiService.getUserPublicKey.mockResolvedValue({ publicKey: "AAAA" } as any);
    const open = jest.spyOn(EmergencyAccessConfirmComponent, "open");
    await create();

    await call("confirm", contact({ id: "ea-2", status: EmergencyAccessStatusType.Accepted }));

    expect(open).not.toHaveBeenCalled();
    expect(emergencyAccessService.confirm).toHaveBeenCalled();
  });

  it("asks before approving a recovery request", async () => {
    dialogService.openSimpleDialog.mockResolvedValue(false);
    await create();

    await call(
      "approve",
      contact({ id: "ea-1", status: EmergencyAccessStatusType.RecoveryInitiated }),
    );

    expect(emergencyAccessService.approve).not.toHaveBeenCalled();

    dialogService.openSimpleDialog.mockResolvedValue(true);
    await call(
      "approve",
      contact({ id: "ea-1", status: EmergencyAccessStatusType.RecoveryInitiated }),
    );
    expect(emergencyAccessService.approve).toHaveBeenCalledWith("ea-1");
  });

  it("rejects a recovery request", async () => {
    await create();

    await call(
      "reject",
      contact({ id: "ea-1", status: EmergencyAccessStatusType.RecoveryApproved }),
    );

    expect(emergencyAccessService.reject).toHaveBeenCalledWith("ea-1");
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "emergencyRejected" }),
    );
  });

  it("resends an invitation", async () => {
    await create();

    await call("reinvite", contact({ id: "ea-1" }));

    expect(emergencyAccessService.reinvite).toHaveBeenCalledWith("ea-1");
  });

  it("surfaces server errors from actions", async () => {
    const error = new Error("server");
    emergencyAccessService.reinvite.mockRejectedValue(error);
    await create();

    await call("reinvite", contact({ id: "ea-1" }));

    expect(validationService.showError).toHaveBeenCalledWith(error);
    expect(toastService.showToast).not.toHaveBeenCalled();
  });
});
