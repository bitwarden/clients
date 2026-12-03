import { ChangeDetectorRef, DestroyRef } from "@angular/core";
import { FormBuilder } from "@angular/forms";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import { MasterPasswordServiceAbstraction } from "@bitwarden/common/key-management/master-password/abstractions/master-password.service.abstraction";
import { MasterPasswordSalt } from "@bitwarden/common/key-management/master-password/types/master-password.types";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { UserFacingError } from "@bitwarden/common/platform/errors";
import { UserId } from "@bitwarden/common/types/guid";
// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { ToastService } from "@bitwarden/components";
import { KdfConfigService } from "@bitwarden/key-management";

import { InputPasswordComponent, InputPasswordFlow } from "./input-password.component";

describe("InputPasswordComponent submit errors", () => {
  let sut: InputPasswordComponent;
  let auditService: MockProxy<AuditService>;
  let kdfConfigService: MockProxy<KdfConfigService>;
  let masterPasswordService: MockProxy<MasterPasswordServiceAbstraction>;
  let toastService: MockProxy<ToastService>;
  let validationService: MockProxy<ValidationService>;
  let logService: MockProxy<LogService>;

  const password = "a-long-enough-new-password";

  function create(flow: InputPasswordFlow, userId?: UserId) {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    sut = new InputPasswordComponent(
      auditService,
      mock(),
      mock<ChangeDetectorRef>(),
      mock(),
      mock<DestroyRef>(),
      new FormBuilder(),
      i18nService,
      kdfConfigService,
      masterPasswordService,
      mock(),
      mock(),
      mock(),
      toastService,
      validationService,
      logService,
    );
    sut.flow = flow;
    sut.email = "user@example.com";
    sut.userId = userId;
    sut.ngOnInit();
    const form = (sut as unknown as { formGroup: InputPasswordComponent["formGroup"] }).formGroup;
    form.patchValue({ newPassword: password, newPasswordConfirm: password });
  }

  beforeEach(() => {
    auditService = mock();
    kdfConfigService = mock();
    masterPasswordService = mock();
    toastService = mock();
    validationService = mock();
    logService = mock();
  });

  it("shows translated copy and logs the detail when the KDF config isn't loaded", async () => {
    create(InputPasswordFlow.SetInitialPasswordAuthedUser, "user-id" as UserId);
    kdfConfigService.getKdfConfig$.mockReturnValue(of(null));

    await sut.submit();

    const error = validationService.showError.mock.calls[0][0];
    expect(error).toBeInstanceOf(UserFacingError);
    expect(error).toMatchObject({
      message: "KdfConfig not found.",
      userMessageKey: "accountDataNotLoadedTryAgain",
      userTitleKey: "passwordNotSaved",
    });
    expect(logService.error).toHaveBeenCalledWith(error);
  });

  it("shows breach-check copy and stops when the breach check can't be reached", async () => {
    create(InputPasswordFlow.SetInitialPasswordAccountRegistration);
    masterPasswordService.emailToSalt.mockReturnValue("user@example.com" as MasterPasswordSalt);
    const fetchError = new TypeError("Failed to fetch");
    auditService.passwordLeaked.mockRejectedValue(fetchError);

    const result = await sut.submit();

    expect(result).toBeUndefined();
    expect(logService.error).toHaveBeenCalledWith(fetchError);
    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      title: "breachCheckFailed",
      message: "breachCheckUnavailable",
    });
    expect(validationService.showError).not.toHaveBeenCalled();
  });
});
