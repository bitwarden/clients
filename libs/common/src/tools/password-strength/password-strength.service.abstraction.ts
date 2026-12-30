import { ZXCVBNResult } from "zxcvbn";

/** Scores one password. See {@link PasswordStrengthServiceAbstraction.getPasswordStrength}. */
export type PasswordStrengthScorer = (
  password: string,
  email?: string,
  userInputs?: string[],
) => ZXCVBNResult;

export abstract class PasswordStrengthServiceAbstraction {
  /**
   * Scores a password with zxcvbn, loading zxcvbn on first use.
   * @param password The password to score. Empty or missing scores as `null`.
   * @param email An email address whose local part counts as user input.
   * @param userInputs More words the password should not be built from.
   */
  abstract getPasswordStrength(
    password: string,
    email?: string,
    userInputs?: string[],
  ): Promise<ZXCVBNResult>;

  /** Resolves, once zxcvbn has loaded, to a synchronous scorer for scoring many passwords. */
  abstract passwordStrengthScorer(): Promise<PasswordStrengthScorer>;
}
