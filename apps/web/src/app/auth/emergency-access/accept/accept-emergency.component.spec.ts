import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ActivatedRoute, Params, provideRouter, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ToastService } from "@bitwarden/components";

import { EmergencyAccessService } from "../services/emergency-access.service";

import { AcceptEmergencyComponent } from "./accept-emergency.component";

describe("AcceptEmergencyComponent", () => {
  const validParams: Params = {
    id: "6c6d7e1a-8f3b-4d2e-9a4b-1f2e3d4c5b6a",
    name: "Jane Doe",
    email: "grantee@example.com",
    token: "invite-token",
  };

  let fixture: ComponentFixture<AcceptEmergencyComponent>;
  let router: Router;
  let authStatus$: BehaviorSubject<AuthenticationStatus>;
  let emergencyAccessService: MockProxy<EmergencyAccessService>;
  let toastService: MockProxy<ToastService>;

  async function render(queryParams: Params, status: AuthenticationStatus): Promise<void> {
    authStatus$.next(status);
    await TestBed.configureTestingModule({
      imports: [AcceptEmergencyComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParams: of(queryParams) } },
        { provide: AuthService, useValue: { activeAccountStatus$: authStatus$ } },
        {
          provide: I18nService,
          useValue: {
            t: (key: string, ...args: string[]) => (args.length ? `${key}: ${args.join()}` : key),
          },
        },
        { provide: ToastService, useValue: toastService },
      ],
    })
      // Overridden here because the component's own imports provide the real service.
      .overrideProvider(EmergencyAccessService, { useValue: emergencyAccessService })
      .compileComponents();

    router = TestBed.inject(Router);
    jest.spyOn(router, "navigate").mockResolvedValue(true);

    fixture = TestBed.createComponent(AcceptEmergencyComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function text(): string {
    return fixture.nativeElement.textContent;
  }

  beforeEach(() => {
    authStatus$ = new BehaviorSubject<AuthenticationStatus>(AuthenticationStatus.LoggedOut);
    emergencyAccessService = mock<EmergencyAccessService>();
    toastService = mock<ToastService>();
  });

  describe("logged out with a valid link", () => {
    beforeEach(async () => {
      await render(validParams, AuthenticationStatus.LoggedOut);
    });

    it("shows the grantor name and the log-in options without accepting", () => {
      expect(text()).toContain("Jane Doe");
      expect(text()).toContain("logIn");
      expect(text()).toContain("createAccount");
      expect(emergencyAccessService.accept).not.toHaveBeenCalled();
    });

    it("links log in to the login page with the invite email", () => {
      const link: HTMLAnchorElement = fixture.nativeElement.querySelector("a");

      expect(link.getAttribute("href")).toBe("/login?email=grantee@example.com");
    });

    it("sends create account to finish-signup with the invite params", () => {
      const button: HTMLButtonElement = fixture.nativeElement.querySelector("button");
      button.click();

      expect(router.navigate).toHaveBeenCalledWith(["/finish-signup"], {
        queryParams: {
          email: "grantee@example.com",
          acceptEmergencyAccessInviteToken: "invite-token",
          emergencyAccessId: validParams.id,
        },
      });
    });
  });

  it.each([AuthenticationStatus.Unlocked, AuthenticationStatus.Locked])(
    "accepts the invite and goes to the vault without showing the log-in options when %s",
    async (status) => {
      emergencyAccessService.accept.mockResolvedValue();

      await render(validParams, status);

      expect(emergencyAccessService.accept).toHaveBeenCalledWith(validParams.id, "invite-token");
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", title: "inviteAccepted" }),
      );
      expect(router.navigate).toHaveBeenCalledWith(["/vault"]);
      expect(text()).not.toContain("logIn");
    },
  );

  it("shows the server reason and leaves the page when the accept fails", async () => {
    emergencyAccessService.accept.mockRejectedValue(new Error("Invalid token."));

    await render(validParams, AuthenticationStatus.Unlocked);

    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: "error",
        message: "emergencyInviteAcceptFailedShort: Invalid token.",
      }),
    );
    expect(router.navigate).toHaveBeenCalledWith(["/"]);
    expect(text()).not.toContain("logIn");
  });

  it("shows the invalid-link error and leaves the page when the link is invalid", async () => {
    await render({ ...validParams, id: "abc" }, AuthenticationStatus.LoggedOut);

    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error", message: "emergencyInviteAcceptFailed" }),
    );
    expect(router.navigate).toHaveBeenCalledWith(["/"]);
    expect(emergencyAccessService.accept).not.toHaveBeenCalled();
    expect(text()).not.toContain("logIn");
  });
});
