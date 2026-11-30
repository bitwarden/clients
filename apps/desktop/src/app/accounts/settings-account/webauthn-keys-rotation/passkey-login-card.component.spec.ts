import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import {
  WebauthnLoginAdminService,
  WebauthnLoginCredentialPrfStatus,
  WebauthnLoginCredentialView,
} from "@bitwarden/angular/auth/webauthn-keys-rotation";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";

import { SETTINGS_WEB_CLIENT_ONLY_API } from "../web-client-only-api";

import { DesktopWebAuthnCapabilityService } from "./desktop-webauthn-capability.service";
import { PasskeyLoginCardComponent } from "./passkey-login-card.component";
import { RemovePasskeyDialogComponent } from "./remove-passkey-dialog.component";

function i18nService(): MockProxy<I18nService> {
  const service = mock<I18nService>();
  service.t.mockImplementation((key: string) => key);
  return service;
}

describe("PasskeyLoginCardComponent", () => {
  const userId = "user-id" as UserId;
  let fixture: ComponentFixture<PasskeyLoginCardComponent>;
  let component: PasskeyLoginCardComponent;
  let webauthnService: MockProxy<WebauthnLoginAdminService>;
  let policyService: MockProxy<PolicyService>;
  let dialogService: MockProxy<DialogService>;
  let credentials$: BehaviorSubject<WebauthnLoginCredentialView[]>;
  let requireSso$: BehaviorSubject<boolean>;
  let webClientOnly: boolean;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let capability: { credentialCreation: boolean; prfAssertion: boolean };

  const enabled = new WebauthnLoginCredentialView(
    "c1",
    "YubiKey",
    WebauthnLoginCredentialPrfStatus.Enabled,
  );
  const supported = new WebauthnLoginCredentialView(
    "c2",
    "Laptop",
    WebauthnLoginCredentialPrfStatus.Supported,
  );
  const unsupported = new WebauthnLoginCredentialView(
    "c3",
    "Old key",
    WebauthnLoginCredentialPrfStatus.Unsupported,
  );

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);
  const queryAll = (selector: string): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll(selector));

  const environmentService = mock<EnvironmentService>();
  (environmentService as any).environment$ = of({ getWebVaultUrl: () => "https://vault.example" });

  async function create() {
    await TestBed.configureTestingModule({
      imports: [PasskeyLoginCardComponent],
      providers: [
        { provide: WebauthnLoginAdminService, useValue: webauthnService },
        { provide: PolicyService, useValue: policyService },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: DialogService, useValue: dialogService },
        { provide: DesktopWebAuthnCapabilityService, useValue: capability },
        { provide: I18nService, useValue: i18nService() },
        { provide: SETTINGS_WEB_CLIENT_ONLY_API, useFactory: () => webClientOnly },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: EnvironmentService, useValue: environmentService },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(PasskeyLoginCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    webClientOnly = false;
    platformUtilsService = mock<PlatformUtilsService>();
    credentials$ = new BehaviorSubject<WebauthnLoginCredentialView[]>([]);
    requireSso$ = new BehaviorSubject(false);
    capability = { credentialCreation: false, prfAssertion: false };
    webauthnService = mock<WebauthnLoginAdminService>();
    webauthnService.getCredentials$.mockReturnValue(credentials$);
    Object.defineProperty(webauthnService, "loading$", { value: of(false) });
    policyService = mock<PolicyService>();
    policyService.policyAppliesToUser$.mockReturnValue(requireSso$);
    dialogService = mock<DialogService>();
  });

  it("explains that passkeys are managed in the web vault when there are none and desktop cannot create one", async () => {
    await create();

    expect(component.available()).toBe(false);
    expect(query("[data-testid='passkey-login-web-only']")).not.toBeNull();
    expect(query("#settings-passkey-login_button_open-web-vault")).not.toBeNull();
    expect(query("#settings-passkey-login_button_new-passkey")).toBeNull();
  });

  it("stays hidden with no passkeys when SSO is required", async () => {
    requireSso$.next(true);
    await create();

    expect(query("[role='group']")).toBeNull();
  });

  it("checks the require-SSO policy for the active user", async () => {
    await create();

    expect(policyService.policyAppliesToUser$).toHaveBeenCalledWith(PolicyType.RequireSso, userId);
  });

  describe("with passkeys", () => {
    beforeEach(() => credentials$.next([enabled, supported, unsupported]));

    it("renders the group header, card and row id", async () => {
      await create();

      expect(component.available()).toBe(true);
      const group = query("[role='group']");
      expect(group?.getAttribute("aria-labelledby")).toBe("settings-passkey-login-header");
      expect(query("h3#settings-passkey-login-header")).not.toBeNull();
      expect(query("bit-card-segmented #settings-row-passkeyLogin")).not.toBeNull();
    });

    it("lists each passkey with its encryption status", async () => {
      await create();

      const names = queryAll("[data-testid='passkey-name']").map((el) => el.textContent?.trim());
      expect(names).toEqual(["YubiKey", "Laptop", "Old key"]);
      const statuses = queryAll("[data-testid='passkey-encryption-status']").map((el) =>
        el.textContent?.trim(),
      );
      expect(statuses).toEqual([
        "usedForEncryption",
        "settingsPasskeyEncryptionAvailableVfo1",
        "encryptionNotSupported",
      ]);
      expect(query("[data-testid='passkey-login-state']")?.textContent?.trim()).toBe("turnedOn");
    });

    it("opens the remove dialog for the chosen passkey", async () => {
      await create();

      const removeSpy = jest.spyOn(RemovePasskeyDialogComponent, "open").mockReturnValue(null!);
      (query("#settings-passkey-login_button_remove-c2") as HTMLButtonElement).click();

      expect(removeSpy).toHaveBeenCalledWith(dialogService, { credential: supported });
    });

    it("disables new passkey and encryption set-up while desktop cannot run WebAuthn", async () => {
      await create();

      const newButton = query("#settings-passkey-login_button_new-passkey") as HTMLButtonElement;
      expect(newButton.getAttribute("aria-disabled")).toBe("true");
      expect(query("[data-testid='passkey-create-unavailable']")).not.toBeNull();
      const enableButton = query(
        "#settings-passkey-login_button_enable-encryption-c2",
      ) as HTMLButtonElement;
      expect(enableButton.getAttribute("aria-disabled")).toBe("true");
      expect(query("#settings-passkey-login_button_enable-encryption-c1")).toBeNull();
    });

    it("enables new passkey once the capability is available", async () => {
      capability.credentialCreation = true;
      await create();

      const newButton = query("#settings-passkey-login_button_new-passkey") as HTMLButtonElement;
      expect(newButton.getAttribute("aria-disabled")).toBeNull();
      expect(query("[data-testid='passkey-create-unavailable']")).toBeNull();
    });

    it("shows SSO-required and hides new passkey when the policy applies", async () => {
      requireSso$.next(true);
      await create();

      expect(query("[data-testid='passkey-login-state']")?.textContent).toContain(
        "ssoLoginIsRequired",
      );
      expect(query("#settings-passkey-login_button_new-passkey")).toBeNull();
      expect(queryAll("[data-testid='passkey-remove-button']")).toHaveLength(3);
    });
  });

  it("shows the limit message instead of new passkey at the maximum", async () => {
    credentials$.next(
      Array.from(
        { length: WebauthnLoginAdminService.MaxCredentialCount },
        (_, i) =>
          new WebauthnLoginCredentialView(
            `c${i}`,
            `Key ${i}`,
            WebauthnLoginCredentialPrfStatus.Enabled,
          ),
      ),
    );
    await create();

    expect(query("[data-testid='passkey-limit-reached']")).not.toBeNull();
    expect(query("#settings-passkey-login_button_new-passkey")).toBeNull();
  });

  it("is available with no passkeys once creation is supported and SSO is not required", async () => {
    capability.credentialCreation = true;
    await create();

    expect(component.available()).toBe(true);
    expect(query("[data-testid='passkey-login-state']")?.textContent?.trim()).toBe("turnedOff");
  });

  describe("web-client-only server API", () => {
    beforeEach(() => {
      webClientOnly = true;
      credentials$.next([supported]);
    });

    it("replaces Remove with a web vault link and never opens the remove dialog", async () => {
      const removeSpy = jest.spyOn(RemovePasskeyDialogComponent, "open").mockReturnValue(null!);
      removeSpy.mockClear();
      await create();

      expect(queryAll("[data-testid='passkey-remove-button']")).toHaveLength(0);
      expect(queryAll("[data-testid='passkey-manage-web-vault-button']")).toHaveLength(1);

      (query("#settings-passkey-login_button_manage-web-vault-c2") as HTMLButtonElement).click();
      await fixture.whenStable();

      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(
        "https://vault.example/#/settings/security/password",
      );
      expect(removeSpy).not.toHaveBeenCalled();
    });
  });
});
