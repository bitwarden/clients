import { MasterPasswordPolicyOptions } from "@bitwarden/common/admin-console/models/domain/master-password-policy-options";
import { PasswordGeneratorOptions } from "@bitwarden/generator-legacy";

/**
 * Raises a set of password generator options to the floor imposed by an
 * organization's master password policy.
 *
 * The user's own generator preferences are preserved wherever they already
 * satisfy the policy; this only ever makes the generated password stronger. A
 * policy requiring a character class turns that class on and guarantees at
 * least one occurrence, and the overall length is widened to fit the policy
 * minimum as well as the sum of the per-class minimums.
 *
 * {@link MasterPasswordPolicyOptions.minComplexity} is not applied here. It is a
 * zxcvbn score, which can't be expressed as a generator option. In practice a
 * password shaped by the rules above reaches the maximum score of 4 at the
 * 12-character minimum the policy allows, but this isn't guaranteed (e.g. a
 * lowercase-only password can score 3). The full policy, including complexity,
 * is still enforced on submit, so in the rare miss the user just regenerates.
 */
export function applyMasterPasswordPolicyToGeneratorOptions(
  options: PasswordGeneratorOptions,
  policy: MasterPasswordPolicyOptions | undefined,
): PasswordGeneratorOptions {
  if (policy == null) {
    return options;
  }

  const applied: PasswordGeneratorOptions = { ...options, type: "password" };

  if (policy.requireUpper) {
    applied.uppercase = true;
    applied.minUppercase = Math.max(1, applied.minUppercase ?? 0);
  }

  if (policy.requireLower) {
    applied.lowercase = true;
    applied.minLowercase = Math.max(1, applied.minLowercase ?? 0);
  }

  if (policy.requireNumbers) {
    applied.number = true;
    applied.minNumber = Math.max(1, applied.minNumber ?? 0);
  }

  if (policy.requireSpecial) {
    applied.special = true;
    applied.minSpecial = Math.max(1, applied.minSpecial ?? 0);
  }

  // A password cannot be shorter than the characters it is required to contain.
  const requiredCharacters =
    (applied.uppercase ? (applied.minUppercase ?? 0) : 0) +
    (applied.lowercase ? (applied.minLowercase ?? 0) : 0) +
    (applied.number ? (applied.minNumber ?? 0) : 0) +
    (applied.special ? (applied.minSpecial ?? 0) : 0);

  applied.length = Math.max(applied.length ?? 0, policy.minLength, requiredCharacters);

  return applied;
}
