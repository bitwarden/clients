import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, Params, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { IconComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SetupProviderComponent } from "./setup-provider.component";

const setupParams: Params = {
  providerId: "provider-1",
  email: "jane@example.com",
  token: "setup-token",
};

describe("SetupProviderComponent", () => {
  let fixture: ComponentFixture<SetupProviderComponent>;
  let authService: MockProxy<AuthService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let router: MockProxy<Router>;
  let route: MockProxy<ActivatedRoute>;

  beforeEach(() => {
    authService = mock<AuthService>();
    platformUtilsService = mock<PlatformUtilsService>();
    router = mock<Router>();
    route = mock<ActivatedRoute>();

    const i18nService = mock<I18nService>();
    // Assertions use the i18n key (plus any params), so no English text is assumed.
    i18nService.t.mockImplementation((key: string, ...params: (string | number | undefined)[]) =>
      [key, ...params].filter((p) => p != null).join(" "),
    );
    router.navigate.mockResolvedValue(true);

    TestBed.configureTestingModule({
      imports: [SetupProviderComponent],
      providers: [
        { provide: ActivatedRoute, useValue: route },
        { provide: AuthService, useValue: authService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: I18nService, useValue: i18nService },
        { provide: Router, useValue: router },
      ],
    }).overrideComponent(SetupProviderComponent, {
      set: { imports: [IconComponent, I18nPipe], schemas: [NO_ERRORS_SCHEMA] },
    });
  });

  // Observables must be assigned after mock(); mock({ queryParams: of() }) never emits.
  async function render(status: AuthenticationStatus, queryParams: Params = setupParams) {
    authService.activeAccountStatus$ = of(status);
    route.queryParams = of(queryParams);

    fixture = TestBed.createComponent(SetupProviderComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function text(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? "";
  }

  function button(label: string): HTMLElement | undefined {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>("button"),
    ).find((el) => el.textContent?.trim() === label);
  }

  describe("logged out", () => {
    it("shows the spinner until the setup link has been resolved", () => {
      authService.activeAccountStatus$ = of(AuthenticationStatus.LoggedOut);
      route.queryParams = of(setupParams);

      fixture = TestBed.createComponent(SetupProviderComponent);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector(".bwi-spinner")).not.toBeNull();
      expect(button("logIn")).toBeUndefined();
    });

    it("replaces the spinner with the provider setup card and the log in action", async () => {
      await render(AuthenticationStatus.LoggedOut);

      expect(fixture.nativeElement.querySelector(".bwi-spinner")).toBeNull();
      expect(text()).toContain("setupProvider");
      expect(text()).toContain("setupProviderLoginDesc");
      expect(button("logIn")).toBeDefined();
      expect(platformUtilsService.showToast).not.toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("sends the invitee email to the login page when logging in", async () => {
      await render(AuthenticationStatus.LoggedOut);

      button("logIn")!.click();
      await fixture.whenStable();

      expect(router.navigate).toHaveBeenCalledWith(["/login"], {
        queryParams: { email: "jane@example.com" },
      });
    });
  });

  describe("logged in", () => {
    it("forwards the setup link parameters to the provider setup page", async () => {
      await render(AuthenticationStatus.Unlocked);

      expect(router.navigate).toHaveBeenCalledWith(["/providers/setup"], {
        queryParams: setupParams,
      });
      expect(platformUtilsService.showToast).not.toHaveBeenCalled();
    });
  });

  it("shows the error and leaves the page when the link is missing a required parameter", async () => {
    const withoutToken: Params = { ...setupParams };
    delete withoutToken.token;

    await render(AuthenticationStatus.LoggedOut, withoutToken);

    expect(platformUtilsService.showToast).toHaveBeenCalledWith(
      "error",
      null,
      "inviteAcceptFailed",
      { timeout: 10000 },
    );
    expect(router.navigate).toHaveBeenCalledWith(["/"]);
    expect(router.navigate).not.toHaveBeenCalledWith(["/providers/setup"], expect.anything());
  });
});
