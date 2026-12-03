import { FormBuilder } from "@angular/forms";
import { mock, MockProxy } from "jest-mock-extended";
import { of, throwError } from "rxjs";

import { LoginStrategyServiceAbstraction } from "@bitwarden/auth/common";
import { PasswordPreloginService } from "@bitwarden/common/auth/password-prelogin";
import { ClientType } from "@bitwarden/common/enums";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import {
  NetworkError,
  PreloginSecurityCheckError,
  UnexpectedServerResponseError,
} from "@bitwarden/common/platform/errors";
// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { ToastService } from "@bitwarden/components";

import { LoginComponentService } from "./login-component.service";
import { LoginComponent } from "./login.component";

describe("LoginComponent submit errors", () => {
  let sut: LoginComponent;
  let passwordPreloginService: MockProxy<PasswordPreloginService>;
  let loginStrategyService: MockProxy<LoginStrategyServiceAbstraction>;
  let toastService: MockProxy<ToastService>;
  let validationService: MockProxy<ValidationService>;
  let logService: MockProxy<LogService>;

  beforeEach(() => {
    passwordPreloginService = mock();
    loginStrategyService = mock();
    toastService = mock();
    validationService = mock();
    logService = mock();
    const platformUtilsService = mock<PlatformUtilsService>();
    platformUtilsService.getClientType.mockReturnValue(ClientType.Web);
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    const loginComponentService = mock<LoginComponentService>();
    loginComponentService.getOrgPoliciesFromOrgInvite.mockResolvedValue(null);

    const deps: Record<string, unknown> = {
      formBuilder: new FormBuilder(),
      i18nService,
      loginComponentService,
      loginStrategyService,
      platformUtilsService,
      toastService,
      logService,
      validationService,
      passwordPreloginService,
    };
    const paramNames = [
      "activatedRoute",
      "anonLayoutWrapperDataService",
      "appIdService",
      "broadcasterService",
      "destroyRef",
      "devicesApiService",
      "formBuilder",
      "i18nService",
      "loginEmailService",
      "loginComponentService",
      "loginStrategyService",
      "messagingService",
      "ngZone",
      "passwordStrengthService",
      "platformUtilsService",
      "policyService",
      "router",
      "toastService",
      "logService",
      "validationService",
      "loginSuccessHandlerService",
      "ssoLoginService",
      "environmentService",
      "passwordPreloginService",
      "organizationInviteService",
    ];
    const args = paramNames.map((name) => deps[name] ?? mock());
    sut = new (LoginComponent as unknown as new (...a: unknown[]) => LoginComponent)(...args);
    sut.formGroup.setValue({
      email: "user@example.com",
      masterPassword: "correct horse battery staple",
      rememberEmail: false,
    });
  });

  it.each([
    {
      description: "an invalid prelogin response",
      error: new UnexpectedServerResponseError(
        "KDF config response does not contain a valid KDF type",
      ),
      title: "loginFailedTitle",
      message: "unexpectedServerResponse",
    },
    {
      description: "prelogin KDF settings below the minimum",
      error: new PreloginSecurityCheckError(
        "PBKDF2 iterations must be at least 5000, but was 0; possible pre-login downgrade attack detected.",
      ),
      title: "loginFailedTitle",
      message: "loginStoppedToProtectAccount",
    },
    {
      description: "a network failure",
      error: new NetworkError("POST https://identity.example.com failed: Failed to fetch"),
      title: "cannotConnectToBitwarden",
      message: "cannotConnectToBitwardenDesc",
    },
  ])(
    "shows translated copy and logs the error for $description",
    async ({ error, title, message }) => {
      passwordPreloginService.getPreloginData$.mockReturnValue(throwError(() => error));

      await sut.submit();

      expect(logService.error).toHaveBeenCalledWith(error);
      expect(toastService.showToast).toHaveBeenCalledWith({ variant: "error", title, message });
      expect(validationService.showError).not.toHaveBeenCalled();
      expect(loginStrategyService.logIn).not.toHaveBeenCalled();
    },
  );

  it("shows translated copy when the identity token response is invalid", async () => {
    passwordPreloginService.getPreloginData$.mockReturnValue(of(undefined));
    const error = new UnexpectedServerResponseError(
      "Identity response does not contain a valid access token",
    );
    loginStrategyService.logIn.mockRejectedValue(error);

    await sut.submit();

    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      title: "loginFailedTitle",
      message: "unexpectedServerResponse",
    });
  });

  it("passes other errors to the validation service", async () => {
    passwordPreloginService.getPreloginData$.mockReturnValue(of(undefined));
    const error = new ErrorResponse({ Message: "Server says no" }, 500);
    loginStrategyService.logIn.mockRejectedValue(error);

    await sut.submit();

    expect(validationService.showError).toHaveBeenCalledWith(error);
    expect(toastService.showToast).not.toHaveBeenCalled();
  });
});
