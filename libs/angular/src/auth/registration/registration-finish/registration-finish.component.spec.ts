import { mock, MockProxy } from "jest-mock-extended";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { PasswordInputResult } from "@bitwarden/auth/angular";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { ToastService } from "@bitwarden/components";

import { RegistrationFinishComponent } from "./registration-finish.component";
import { RegistrationFinishService } from "./registration-finish.service";

describe("RegistrationFinishComponent submit errors", () => {
  let toastService: MockProxy<ToastService>;
  let registrationFinishService: MockProxy<RegistrationFinishService>;
  let validationService: MockProxy<ValidationService>;
  let logService: MockProxy<LogService>;
  let sut: RegistrationFinishComponent;

  const submit = () =>
    sut.handlePasswordFormSubmit({ newPassword: "password" } as PasswordInputResult);

  beforeEach(() => {
    toastService = mock();
    registrationFinishService = mock();
    validationService = mock();
    logService = mock();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    sut = new RegistrationFinishComponent(
      mock(),
      mock(),
      toastService,
      i18nService,
      registrationFinishService,
      validationService,
      mock(),
      mock(),
      logService,
      mock(),
      mock(),
      mock(),
      mock(),
      mock(),
    );
  });

  it.each([
    { description: "the SDK isn't available", error: new Error("SDK not available") },
    {
      description: "a transport error",
      error: new Error("error in reqwest-middleware: error sending request for url"),
    },
    {
      description: "a non-JSON error page",
      error: new Error("error in response: status code 502 Bad Gateway: <html>"),
    },
  ])("shows translated copy and logs the detail for $description", async ({ error }) => {
    registrationFinishService.finishRegistration.mockRejectedValue(error);

    await submit();

    expect(logService.error).toHaveBeenCalledWith(error);
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      title: "accountNotCreated",
      message: "accountNotCreatedTryAgain",
    });
    expect(validationService.showError).not.toHaveBeenCalled();
  });

  it.each([
    { description: "an ErrorResponse", error: new ErrorResponse({ Message: "Email taken" }, 400) },
    {
      description: "an SDK error with a server JSON body",
      error: new Error('[400 Bad Request] {"message":"Email taken"}'),
    },
  ])("passes $description to the validation service", async ({ error }) => {
    registrationFinishService.finishRegistration.mockRejectedValue(error);

    await submit();

    expect(validationService.showError).toHaveBeenCalledWith(error);
    expect(toastService.showToast).not.toHaveBeenCalled();
  });

  it("shows the invite copy for an expired token", async () => {
    registrationFinishService.finishRegistration.mockRejectedValue(new Error("Expired token."));

    await submit();

    expect(validationService.showError).toHaveBeenCalledWith("inviteAcceptFailed");
  });
});
