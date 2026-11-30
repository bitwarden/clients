import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import {
  UserDecryptionOptions,
  UserDecryptionOptionsServiceAbstraction,
} from "@bitwarden/auth/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import {
  OrganizationUserStatusType,
  OrganizationUserType,
} from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { SsoLoginServiceAbstraction } from "@bitwarden/common/auth/abstractions/sso-login.service.abstraction";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";

import { SettingsOrganizationsComponent } from "./settings-organizations.component";

const userId = "user-id" as UserId;

function org(values: Partial<Organization>): Organization {
  return Object.assign(Object.create(Organization.prototype) as Organization, {
    enabled: true,
    status: OrganizationUserStatusType.Confirmed,
    type: OrganizationUserType.User,
    useSso: false,
    ssoBound: false,
    identifier: undefined,
    userIsClaimedByOrganization: false,
    ...values,
  });
}

function decryption(values: Partial<UserDecryptionOptions>): UserDecryptionOptions {
  return Object.assign(Object.create(UserDecryptionOptions.prototype), {
    hasMasterPassword: true,
    trustedDeviceOption: undefined,
    keyConnectorOption: undefined,
    ...values,
  });
}

describe("SettingsOrganizationsComponent", () => {
  let fixture: ComponentFixture<SettingsOrganizationsComponent>;
  let component: SettingsOrganizationsComponent;
  let organizations$: BehaviorSubject<Organization[]>;
  let decryption$: BehaviorSubject<UserDecryptionOptions>;
  let organizationApiService: MockProxy<OrganizationApiServiceAbstraction>;
  let apiService: MockProxy<ApiService>;
  let ssoLoginService: MockProxy<SsoLoginServiceAbstraction>;
  let syncService: MockProxy<SyncService>;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let validationService: MockProxy<ValidationService>;

  const acme = org({
    id: "org-a" as any,
    name: "Acme",
    type: OrganizationUserType.Owner,
    useSso: true,
    identifier: "acme",
    ssoBound: true,
  });
  const globex = org({
    id: "org-b" as any,
    name: "Globex",
    enabled: false,
    status: OrganizationUserStatusType.Accepted,
  });

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  function render() {
    fixture = TestBed.createComponent(SettingsOrganizationsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(async () => {
    organizations$ = new BehaviorSubject<Organization[]>([globex, acme]);
    decryption$ = new BehaviorSubject(decryption({}));
    organizationApiService = mock<OrganizationApiServiceAbstraction>();
    apiService = mock<ApiService>();
    ssoLoginService = mock<SsoLoginServiceAbstraction>();
    syncService = mock<SyncService>();
    syncService.fullSync.mockResolvedValue(true);
    dialogService = mock<DialogService>();
    toastService = mock<ToastService>();
    validationService = mock<ValidationService>();

    const organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(organizations$);
    const userDecryptionOptionsService = mock<UserDecryptionOptionsServiceAbstraction>();
    userDecryptionOptionsService.userDecryptionOptionsById$.mockReturnValue(decryption$);
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [SettingsOrganizationsComponent],
      providers: [
        {
          provide: AccountService,
          useValue: mockAccountServiceWith(userId, { email: "me@example.com" }),
        },
        { provide: OrganizationService, useValue: organizationService },
        { provide: OrganizationApiServiceAbstraction, useValue: organizationApiService },
        {
          provide: UserDecryptionOptionsServiceAbstraction,
          useValue: userDecryptionOptionsService,
        },
        { provide: ApiService, useValue: apiService },
        { provide: SsoLoginServiceAbstraction, useValue: ssoLoginService },
        { provide: SyncService, useValue: syncService },
        { provide: DialogService, useValue: dialogService },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: ValidationService, useValue: validationService },
      ],
    }).compileComponents();
  });

  it("is hidden when the account has no organizations", () => {
    organizations$.next([]);
    render();

    expect(component.available()).toBe(false);
    expect(query("[role='group']")).toBeNull();
  });

  it("renders the group header, card and first row id", () => {
    render();

    expect(component.available()).toBe(true);
    expect(query("[role='group']")?.getAttribute("aria-labelledby")).toBe(
      "settings-organizations-header",
    );
    expect(query("bit-card-segmented")).not.toBeNull();
    expect(query("#settings-row-organizations")?.textContent).toContain("Acme");
  });

  it("lists organizations by name with role and status", () => {
    render();

    const rows = fixture.nativeElement.querySelectorAll("[data-testid='settings-organization']");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("owner");
    const globexStatuses = Array.from(
      rows[1].querySelectorAll("[data-testid='settings-organization-status']"),
    ).map((el: any) => el.textContent.trim());
    expect(globexStatuses).toEqual([
      "organizationIsDisabled",
      "orgMembershipAwaitingConfirmationVfo1",
    ]);
  });

  it("only offers unlink SSO for SSO-bound organizations", () => {
    render();

    const [acmeRow, globexRow] = component["rows"]();
    expect(acmeRow.showUnlinkSso).toBe(true);
    expect(globexRow.showUnlinkSso).toBe(false);
  });

  it("hides leave for the organization that claims the account", () => {
    organizations$.next([org({ ...acme, userIsClaimedByOrganization: true }), globex]);
    render();

    const [acmeRow, globexRow] = component["rows"]();
    expect(acmeRow.showLeave).toBe(false);
    expect(globexRow.showLeave).toBe(true);
  });

  it("hides leave for trusted-device users without a master password", () => {
    decryption$.next(decryption({ hasMasterPassword: false, trustedDeviceOption: {} as any }));
    render();

    expect(component["rows"]().every((row) => !row.showLeave)).toBe(true);
    expect(query("#settings-organizations_button_options-org-b")).toBeNull();
  });

  it("does not leave when the confirmation is cancelled", async () => {
    render();
    dialogService.openSimpleDialog.mockResolvedValue(false);

    await component["leave"](globex);

    expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
      expect.objectContaining({ type: "warning", title: "Globex" }),
    );
    expect(organizationApiService.leave).not.toHaveBeenCalled();
  });

  it("leaves after confirmation and clears the SSO-required cache", async () => {
    render();
    dialogService.openSimpleDialog.mockResolvedValue(true);

    await component["leave"](globex);

    expect(organizationApiService.leave).toHaveBeenCalledWith("org-b");
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "leftOrganization" }),
    );
    expect(ssoLoginService.removeFromSsoRequiredCacheIfPresent).toHaveBeenCalledWith(
      "me@example.com",
      userId,
    );
  });

  it("shows the API error when leaving fails", async () => {
    render();
    dialogService.openSimpleDialog.mockResolvedValue(true);
    const error = new Error("nope");
    organizationApiService.leave.mockRejectedValueOnce(error);

    await component["leave"](globex);

    expect(validationService.showError).toHaveBeenCalledWith(error);
    expect(toastService.showToast).not.toHaveBeenCalled();
  });

  it("does not unlink SSO when the confirmation is cancelled", async () => {
    render();
    dialogService.openSimpleDialog.mockResolvedValue(false);

    await component["unlinkSso"](acme);

    expect(apiService.deleteSsoUser).not.toHaveBeenCalled();
  });

  it("unlinks SSO after confirmation and syncs", async () => {
    render();
    dialogService.openSimpleDialog.mockResolvedValue(true);

    await component["unlinkSso"](acme);

    expect(apiService.deleteSsoUser).toHaveBeenCalledWith("org-a");
    expect(syncService.fullSync).toHaveBeenCalledWith(true);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "unlinkedSso" }),
    );
  });

  it("shows the API error when unlinking SSO fails", async () => {
    render();
    dialogService.openSimpleDialog.mockResolvedValue(true);
    const error = new Error("nope");
    apiService.deleteSsoUser.mockRejectedValueOnce(error);

    await component["unlinkSso"](acme);

    expect(validationService.showError).toHaveBeenCalledWith(error);
    expect(toastService.showToast).not.toHaveBeenCalled();
  });
});
