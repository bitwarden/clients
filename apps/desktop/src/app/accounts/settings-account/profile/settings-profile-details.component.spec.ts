import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { ChangeAvatarDialogComponent } from "@bitwarden/angular/auth/profile";
import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { TokenService } from "@bitwarden/common/auth/abstractions/token.service";
import { UpdateProfileRequest } from "@bitwarden/common/auth/models/request/update-profile.request";
import { ProfileResponse } from "@bitwarden/common/models/response/profile.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";

import { SettingsProfileChangeEmailDialogComponent } from "./settings-profile-change-email-dialog.component";
import { SettingsProfileDetailsComponent } from "./settings-profile-details.component";

describe("SettingsProfileDetailsComponent", () => {
  const userId = "user-id" as UserId;

  let fixture: ComponentFixture<SettingsProfileDetailsComponent>;
  let component: SettingsProfileDetailsComponent;
  let accountService: FakeAccountService;
  let apiService: MockProxy<ApiService>;
  let avatarService: MockProxy<AvatarService>;
  let dialogService: MockProxy<DialogService>;
  let organizationService: MockProxy<OrganizationService>;
  let toastService: MockProxy<ToastService>;
  let tokenService: MockProxy<TokenService>;
  let logService: MockProxy<LogService>;
  let userDecryptionOptionsService: MockProxy<UserDecryptionOptionsServiceAbstraction>;
  let hasMasterPassword$: BehaviorSubject<boolean>;
  let organizations$: BehaviorSubject<Organization[]>;

  const profile = () =>
    ({ id: userId, name: "Original Name", email: "user@example.com" }) as ProfileResponse;

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  // Template-only members are protected; reach them through an index signature in tests.
  const call = <T>(name: string): T =>
    (component as unknown as Record<string, () => T>)[name].call(component);

  async function create(accountInfo: { emailVerified?: boolean } = {}) {
    accountService = mockAccountServiceWith(userId, {
      email: "user@example.com",
      emailVerified: accountInfo.emailVerified ?? true,
    });
    TestBed.overrideProvider(AccountService, { useValue: accountService });
    fixture = TestBed.createComponent(SettingsProfileDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    apiService = mock<ApiService>();
    avatarService = mock<AvatarService>();
    dialogService = mock<DialogService>();
    organizationService = mock<OrganizationService>();
    toastService = mock<ToastService>();
    tokenService = mock<TokenService>();
    logService = mock<LogService>();
    userDecryptionOptionsService = mock<UserDecryptionOptionsServiceAbstraction>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    hasMasterPassword$ = new BehaviorSubject<boolean>(true);
    organizations$ = new BehaviorSubject<Organization[]>([]);
    userDecryptionOptionsService.hasMasterPasswordById$.mockReturnValue(hasMasterPassword$);
    organizationService.organizations$.mockReturnValue(organizations$);
    Object.defineProperty(avatarService, "avatarColor$", { value: of("#aabbcc") });
    apiService.getProfile.mockResolvedValue(profile());
    apiService.putProfile.mockImplementation(
      async (request: UpdateProfileRequest) =>
        ({ ...profile(), name: request.name }) as ProfileResponse,
    );

    await TestBed.configureTestingModule({
      imports: [SettingsProfileDetailsComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: ApiService, useValue: apiService },
        { provide: AvatarService, useValue: avatarService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: OrganizationService, useValue: organizationService },
        { provide: ToastService, useValue: toastService },
        { provide: TokenService, useValue: tokenService },
        { provide: ValidationService, useValue: mock<ValidationService>() },
        {
          provide: UserDecryptionOptionsServiceAbstraction,
          useValue: userDecryptionOptionsService,
        },
      ],
    }).compileComponents();
  });

  it("is available when an account is active", async () => {
    await create();

    expect(component.available()).toBe(true);
  });

  it("renders the group header, segmented card and row ids", async () => {
    await create();

    const group = query("[role='group']");
    expect(group?.getAttribute("aria-labelledby")).toBe("settings-profile-details-header");
    expect(query("h3#settings-profile-details-header")).not.toBeNull();
    expect(query("bit-card-segmented")).not.toBeNull();
    expect(query("#settings-row-profileName")).not.toBeNull();
    expect(query("#settings-row-changeEmail")).not.toBeNull();
    expect(query("#settings-row-avatarColor")).not.toBeNull();
  });

  it("loads the profile name into the name field", async () => {
    await create();

    const input = query("#settings-profile-details_input_name") as HTMLInputElement;
    expect(input.value).toBe("Original Name");
    expect(query("[data-testid='settings-email']")?.textContent?.trim()).toBe("user@example.com");
  });

  describe("profile load error", () => {
    beforeEach(() => {
      apiService.getProfile.mockRejectedValue(new Error("network"));
    });

    it("shows an error with a retry action and hides the name field", async () => {
      await create();

      expect(query("[data-testid='settings-profile-load-error']")).not.toBeNull();
      expect(query("#settings-profile-details_input_name")).toBeNull();
      expect(query("#settings-profile-details_button_retry")).not.toBeNull();
      expect(logService.error).toHaveBeenCalled();
    });

    it("disables the avatar action while no profile is loaded", async () => {
      await create();

      const button = query(
        "#settings-profile-details_button_customize-avatar",
      ) as HTMLButtonElement;
      expect(button.getAttribute("aria-disabled")).toBe("true");
    });

    it("recovers when retry succeeds", async () => {
      await create();
      apiService.getProfile.mockResolvedValue(profile());

      await call<Promise<void>>("loadProfile");
      fixture.detectChanges();

      expect(query("[data-testid='settings-profile-load-error']")).toBeNull();
      expect(query("#settings-profile-details_input_name")).not.toBeNull();
    });
  });

  describe("saveName", () => {
    it("saves the trimmed name, updates the local account and shows a toast", async () => {
      await create();
      const control = (component as unknown as { nameControl: { setValue(v: string): void } })
        .nameControl;
      control.setValue("  New Name  ");

      await call<Promise<void>>("saveName");

      expect(apiService.putProfile).toHaveBeenCalledWith(new UpdateProfileRequest("New Name"));
      expect(accountService.mock.setAccountName).toHaveBeenCalledWith(userId, "New Name");
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "accountUpdated" }),
      );
    });

    it("does not show success or update local state when the server rejects the change", async () => {
      await create();
      apiService.putProfile.mockRejectedValue(new Error("bad request"));
      (component as unknown as { nameControl: { setValue(v: string): void } }).nameControl.setValue(
        "New Name",
      );

      await expect(call<Promise<void>>("saveName")).rejects.toThrow("bad request");

      expect(accountService.mock.setAccountName).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
    });
  });

  describe("save name button", () => {
    const saveButton = () =>
      query("#settings-profile-details_button_save-name") as HTMLButtonElement;
    const nameInput = () => query("#settings-profile-details_input_name") as HTMLInputElement;
    const isDisabled = () => saveButton().getAttribute("aria-disabled") === "true";

    async function type(value: string) {
      nameInput().value = value;
      nameInput().dispatchEvent(new Event("input"));
      fixture.detectChanges();
    }

    async function settle() {
      await fixture.whenStable();
      fixture.detectChanges();
    }

    it("is disabled while the name is unchanged", async () => {
      await create();

      expect(isDisabled()).toBe(true);
    });

    it("is enabled once the name is edited", async () => {
      await create();

      await type("Another Name");

      expect(isDisabled()).toBe(false);
    });

    it("is disabled again when the edit is reverted to the saved name", async () => {
      await create();

      await type("Another Name");
      await type("Original Name");

      expect(isDisabled()).toBe(true);
    });

    it("stays disabled when only surrounding whitespace is added", async () => {
      await create();

      await type("  Original Name ");

      expect(isDisabled()).toBe(true);
    });

    it("is disabled again after a successful save", async () => {
      await create();
      await type("Another Name");

      saveButton().click();
      await settle();

      expect(apiService.putProfile).toHaveBeenCalledWith(new UpdateProfileRequest("Another Name"));
      expect(isDisabled()).toBe(true);
    });

    it("stays enabled after a failed save so the user can retry", async () => {
      await create();
      apiService.putProfile.mockRejectedValue(new Error("bad request"));
      await type("Another Name");

      await expect(call<Promise<void>>("saveName")).rejects.toThrow("bad request");
      await settle();

      expect(isDisabled()).toBe(false);
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("does nothing when clicked while disabled", async () => {
      await create();

      saveButton().click();
      await settle();

      expect(apiService.putProfile).not.toHaveBeenCalled();
    });

    it("saves when Enter is pressed in the name field", async () => {
      await create();
      await type("Another Name");

      const event = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
      nameInput().dispatchEvent(event);
      await settle();

      expect(event.defaultPrevented).toBe(true);
      expect(apiService.putProfile).toHaveBeenCalledWith(new UpdateProfileRequest("Another Name"));
      expect(isDisabled()).toBe(true);
    });

    it("ignores Enter in the name field when nothing changed", async () => {
      await create();

      nameInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
      await settle();

      expect(apiService.putProfile).not.toHaveBeenCalled();
    });

    it("sends the new name only once when Enter and click race", async () => {
      await create();
      await type("Another Name");

      nameInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
      saveButton().click();
      await settle();

      expect(apiService.putProfile).toHaveBeenCalledTimes(1);
    });

    it("limits the name to 50 characters like the server", async () => {
      await create();

      expect(nameInput().maxLength).toBe(50);
    });

    it("keeps the avatar initials in step with the saved name", async () => {
      await create();
      await type("Another Name");

      saveButton().click();
      await settle();

      expect(query("[data-testid='settings-profile-avatar']")?.textContent).toContain("AN");
    });
  });

  describe("change email", () => {
    it("opens the change email dialog for users with a master password", async () => {
      await create();
      const openSpy = jest.spyOn(SettingsProfileChangeEmailDialogComponent, "open");

      (query("#settings-profile-details_button_change-email") as HTMLButtonElement).click();

      expect(openSpy).toHaveBeenCalledWith(dialogService);
    });

    it("hides the change email action when the user has no master password", async () => {
      hasMasterPassword$.next(false);
      await create();

      expect(query("#settings-row-changeEmail")).not.toBeNull();
      expect(query("#settings-profile-details_button_change-email")).toBeNull();
    });
  });

  it("opens the shared avatar dialog with the loaded profile", async () => {
    await create();
    const openSpy = jest
      .spyOn(ChangeAvatarDialogComponent, "open")
      .mockReturnValue(undefined as never);

    (query("#settings-profile-details_button_customize-avatar") as HTMLButtonElement).click();

    expect(openSpy).toHaveBeenCalledWith(dialogService, {
      data: { profile: expect.objectContaining({ id: userId }), simplified: true },
    });
  });

  describe("claimed account notice", () => {
    it("is hidden when no organization claims the account", async () => {
      await create();

      expect(query("[data-testid='settings-profile-claimed-notice']")).toBeNull();
    });

    it("names the claiming organization", async () => {
      organizations$.next([{ name: "Acme", userIsClaimedByOrganization: true } as Organization]);
      await create();

      expect(query("[data-testid='settings-profile-claimed-notice']")).not.toBeNull();
    });
  });

  describe("verify email", () => {
    it("hides the verify email row when the email is verified", async () => {
      await create({ emailVerified: true });

      expect(query("#settings-row-verifyEmail")).toBeNull();
    });

    it("shows the verify email row when the email is unverified", async () => {
      await create({ emailVerified: false });

      expect(query("#settings-row-verifyEmail")).not.toBeNull();
    });

    it("marks the account verified when the refreshed token is already verified", async () => {
      await create({ emailVerified: false });
      tokenService.getEmailVerified.mockResolvedValue(true);

      await call<Promise<void>>("sendVerificationEmail");

      expect(apiService.refreshIdentityToken).toHaveBeenCalled();
      expect(accountService.mock.setAccountEmailVerified).toHaveBeenCalledWith(userId, true);
      expect(apiService.postAccountVerifyEmail).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "emailVerified" }),
      );
    });

    it("sends a verification email when the address is still unverified", async () => {
      await create({ emailVerified: false });
      tokenService.getEmailVerified.mockResolvedValue(false);

      await call<Promise<void>>("sendVerificationEmail");

      expect(apiService.postAccountVerifyEmail).toHaveBeenCalled();
      expect(accountService.mock.setAccountEmailVerified).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "checkInboxForVerification" }),
      );
    });

    it("surfaces a failure to send without a success toast", async () => {
      await create({ emailVerified: false });
      tokenService.getEmailVerified.mockResolvedValue(false);
      apiService.postAccountVerifyEmail.mockRejectedValue(new Error("rate limited"));

      await expect(call<Promise<void>>("sendVerificationEmail")).rejects.toThrow("rate limited");
      expect(toastService.showToast).not.toHaveBeenCalled();
    });
  });
});
