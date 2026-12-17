import {
  AutofillCancelUserVerificationCommand,
  MacOsAutofillUserVerificationParams,
} from "../models/autofill-user-verification.command";

import {
  Fido2UserVerificationOperation,
  Fido2UserVerificationRequest,
} from "./desktop-fido2-user-verification.service.abstraction";
import { DesktopFido2UserVerificationServiceBase } from "./desktop-fido2-user-verification.service.base";

/**
 * Verifies the user with Touch ID embedded in Bitwarden's own panel, or with
 * the device password through the system prompt.
 *
 * See `apps/desktop/desktop_native/objc/src/native/autofill/user_verification_panel.m`
 * for the native implementation.
 */
export class DesktopFido2MacOsUserVerificationService extends DesktopFido2UserVerificationServiceBase {
  protected readonly logPrefix = "[DesktopFido2MacOsUserVerificationService]";

  /** The panel is Bitwarden's own window, so no window handle is needed. */
  protected buildParams(
    request: Fido2UserVerificationRequest,
  ): MacOsAutofillUserVerificationParams {
    return {
      username: request.username,
      rpId: request.rpId,
      operation: request.operation,
      displayHint: this.displayHint(request),
    };
  }

  protected dismissPrompt(): void {
    void ipc.autofill.desktopAutofill.runCommand<AutofillCancelUserVerificationCommand>({
      namespace: "autofill",
      command: "cancelUserVerification",
      params: {},
    });
  }

  protected messageKey(operation: Fido2UserVerificationOperation): string {
    return {
      registration: "confirmPasskeyRegistrationMacOS",
      overwrite: "confirmPasskeyOverwriteMacOS",
      assertion: "confirmPasskeyAssertionMacOS",
    }[operation];
  }
}
