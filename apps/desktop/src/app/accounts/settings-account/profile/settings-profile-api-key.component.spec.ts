import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { ApiKeyComponent } from "@bitwarden/angular/auth/profile";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { SecretVerificationRequest } from "@bitwarden/common/auth/models/request/secret-verification.request";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";

import { SettingsProfileApiKeyComponent } from "./settings-profile-api-key.component";

describe("SettingsProfileApiKeyComponent", () => {
  const userId = "user-id" as UserId;

  let fixture: ComponentFixture<SettingsProfileApiKeyComponent>;
  let component: SettingsProfileApiKeyComponent;
  let accountService: FakeAccountService;
  let apiService: MockProxy<ApiService>;
  let dialogService: MockProxy<DialogService>;
  let openSpy: jest.SpyInstance;

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  const click = async (selector: string) => {
    (query(selector) as HTMLButtonElement).click();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    accountService = mockAccountServiceWith(userId);
    apiService = mock<ApiService>();
    dialogService = mock<DialogService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    openSpy = jest.spyOn(ApiKeyComponent, "open").mockReturnValue(undefined as never);

    await TestBed.configureTestingModule({
      imports: [SettingsProfileApiKeyComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: ApiService, useValue: apiService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsProfileApiKeyComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    openSpy.mockRestore();
  });

  it("is available when an account is active", () => {
    expect(component.available()).toBe(true);
  });

  it("is not available without an active account", () => {
    accountService.activeAccountSubject.next(null);
    fixture.detectChanges();

    expect(component.available()).toBe(false);
  });

  it("renders the group header, segmented card and row id", () => {
    const group = query("[role='group']");
    expect(group?.getAttribute("aria-labelledby")).toBe("settings-profile-api-key-header");
    expect(query("h3#settings-profile-api-key-header")).not.toBeNull();
    expect(query("bit-card-segmented")).not.toBeNull();
    expect(query("#settings-row-apiKey")).not.toBeNull();
  });

  it("opens the shared API key dialog in view mode for the active user", async () => {
    await click("#settings-profile-api-key_button_view");

    expect(openSpy).toHaveBeenCalledWith(dialogService, {
      data: expect.objectContaining({
        keyType: "user",
        entityId: userId,
        scope: "api",
        grantType: "client_credentials",
        apiKeyTitle: "viewApiKey",
        apiKeyWarning: "userApiKeyWarning",
        apiKeyDescription: "userApiKeyDesc",
      }),
    });
    expect(openSpy.mock.calls[0][1].data.isRotation).toBeUndefined();
  });

  it("does not call the API before the dialog has verified the user", async () => {
    await click("#settings-profile-api-key_button_view");
    await click("#settings-profile-api-key_button_rotate");

    expect(apiService.postUserApiKey).not.toHaveBeenCalled();
    expect(apiService.postUserRotateApiKey).not.toHaveBeenCalled();
  });

  it("wires view to postUserApiKey", async () => {
    await click("#settings-profile-api-key_button_view");
    const request = new SecretVerificationRequest();

    await openSpy.mock.calls[0][1].data.postKey(userId, request);

    expect(apiService.postUserApiKey).toHaveBeenCalledWith(userId, request);
    expect(apiService.postUserRotateApiKey).not.toHaveBeenCalled();
  });

  it("opens rotation as a confirmation step that explains the old key stops working", async () => {
    await click("#settings-profile-api-key_button_rotate");

    const data = openSpy.mock.calls[0][1].data;
    expect(data.isRotation).toBe(true);
    expect(data.apiKeyTitle).toBe("rotateApiKey");
    expect(data.apiKeyDescription).toBe("apiKeyRotateDesc");

    const request = new SecretVerificationRequest();
    await data.postKey(userId, request);
    expect(apiService.postUserRotateApiKey).toHaveBeenCalledWith(userId, request);
    expect(apiService.postUserApiKey).not.toHaveBeenCalled();
  });
});
