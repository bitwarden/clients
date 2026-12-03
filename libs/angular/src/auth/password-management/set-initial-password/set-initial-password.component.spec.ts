import { mock, MockProxy } from "jest-mock-extended";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { PasswordInputResult } from "@bitwarden/auth/angular";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { ToastService } from "@bitwarden/components";

import { SetInitialPasswordComponent } from "./set-initial-password.component";

describe("SetInitialPasswordComponent", () => {
  let toastService: MockProxy<ToastService>;
  let logService: MockProxy<LogService>;
  let validationService: MockProxy<ValidationService>;
  let sut: SetInitialPasswordComponent;

  beforeEach(() => {
    toastService = mock();
    logService = mock();
    validationService = mock();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    sut = new SetInitialPasswordComponent(
      mock(),
      mock(),
      mock(),
      mock(),
      i18nService,
      mock(),
      logService,
      mock(),
      mock(),
      mock(),
      mock(),
      mock(),
      mock(),
      mock(),
      mock(),
      toastService,
      validationService,
    );
  });

  it("shows translated copy and logs the detail when the user type couldn't be determined", async () => {
    await (
      sut as unknown as { handlePasswordFormSubmit(r: PasswordInputResult): Promise<void> }
    ).handlePasswordFormSubmit({ newPassword: "password" } as PasswordInputResult);

    expect(logService.error).toHaveBeenCalledWith(
      "Unexpected user type: undefined. Could not set initial password.",
    );
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      title: "passwordNotSaved",
      message: "accountDataNotLoadedTryAgain",
    });
    expect(validationService.showError).not.toHaveBeenCalled();
  });
});
