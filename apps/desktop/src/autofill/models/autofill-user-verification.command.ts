import { Fido2UserVerificationOperation } from "../services/desktop-fido2-user-verification.service.abstraction";

import { AutofillCommandDefinition, AutofillCommandOutput } from "./autofill-command";

export interface AutofillUserVerificationCommand extends AutofillCommandDefinition {
  name: "userVerification";
  input: AutofillUserVerificationParams;
  output: AutofillUserVerificationResult;
}

/** Closes any open verification prompt, which then reports `cancelled`. macOS only. */
export interface AutofillCancelUserVerificationCommand extends AutofillCommandDefinition {
  name: "cancelUserVerification";
  input: Record<string, never>;
  output: AutofillCommandOutput<Record<string, never>>;
}

export type AutofillUserVerificationParams =
  WindowsAutofillUserVerificationParams | MacOsAutofillUserVerificationParams;

export type WindowsAutofillUserVerificationParams = {
  /** Base64 encoded bytes of the handle of the window to attach the prompt to. */
  windowHandle: string;
  /** Opaque context binding the prompt to the WebAuthn operation that needs it. */
  transactionContext: string;
  displayHint: string;
  username: string;
};

export type MacOsAutofillUserVerificationParams = {
  displayHint: string;
  username: string;
  rpId: string;
  operation: Fido2UserVerificationOperation;
};

/**
 * Whether the user completed verification or dismissed the prompt.
 *
 * Dismissal is reported as a successful command with a `cancelled` outcome so
 * that callers don't have to recognize platform-specific error strings.
 */
export type AutofillUserVerificationOutcome = "verified" | "cancelled";

export type AutofillUserVerificationResult = AutofillCommandOutput<{
  outcome: AutofillUserVerificationOutcome;
}>;
