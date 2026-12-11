import { MasterPasswordPolicyOptions } from "@bitwarden/common/admin-console/models/domain/master-password-policy-options";
import { PasswordGeneratorOptions } from "@bitwarden/generator-legacy";

import { applyMasterPasswordPolicyToGeneratorOptions } from "./master-password-policy-generator-options";

function policy(overrides: Partial<MasterPasswordPolicyOptions> = {}) {
  return Object.assign(new MasterPasswordPolicyOptions(), overrides);
}

describe("applyMasterPasswordPolicyToGeneratorOptions", () => {
  const baseOptions: PasswordGeneratorOptions = {
    type: "password",
    length: 14,
    uppercase: false,
    lowercase: true,
    minLowercase: 1,
    number: false,
    special: false,
  };

  it("returns the options unchanged when there is no policy", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(baseOptions, undefined);

    expect(result).toBe(baseOptions);
  });

  it("does not mutate the options passed in", () => {
    const options = { ...baseOptions };

    applyMasterPasswordPolicyToGeneratorOptions(options, policy({ requireSpecial: true }));

    expect(options).toEqual(baseOptions);
  });

  it("forces password generation so character class rules can be honored", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(
      { ...baseOptions, type: "passphrase" },
      policy({ requireUpper: true }),
    );

    expect(result.type).toBe("password");
  });

  it("enables each required character class with a minimum of one", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(
      baseOptions,
      policy({
        requireUpper: true,
        requireLower: true,
        requireNumbers: true,
        requireSpecial: true,
      }),
    );

    expect(result).toMatchObject({
      uppercase: true,
      minUppercase: 1,
      lowercase: true,
      minLowercase: 1,
      number: true,
      minNumber: 1,
      special: true,
      minSpecial: 1,
    });
  });

  it("raises the length to the policy minimum", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(
      baseOptions,
      policy({ minLength: 16 }),
    );

    expect(result.length).toBe(16);
  });

  it("preserves a user length that already exceeds the policy minimum", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(
      { ...baseOptions, length: 32 },
      policy({ minLength: 16 }),
    );

    expect(result.length).toBe(32);
  });

  it("preserves user minimums that already exceed the policy requirement", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(
      { ...baseOptions, special: true, minSpecial: 5 },
      policy({ requireSpecial: true }),
    );

    expect(result.minSpecial).toBe(5);
  });

  it("does not disable character classes the policy is silent about", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(
      { ...baseOptions, special: true, minSpecial: 2 },
      policy({ requireUpper: true }),
    );

    expect(result).toMatchObject({ special: true, minSpecial: 2 });
  });

  it("widens the length to fit the sum of the required minimums", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(
      {
        ...baseOptions,
        length: 4,
        uppercase: true,
        minUppercase: 3,
        lowercase: true,
        minLowercase: 3,
        number: true,
        minNumber: 3,
        special: true,
        minSpecial: 3,
      },
      policy({ minLength: 8 }),
    );

    expect(result.length).toBe(12);
  });

  it("ignores minimums belonging to disabled character classes when sizing the length", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(
      { ...baseOptions, length: 10, special: false, minSpecial: 20 },
      policy({ minLength: 10 }),
    );

    expect(result.length).toBe(10);
  });

  it("leaves minComplexity to the caller", () => {
    const result = applyMasterPasswordPolicyToGeneratorOptions(
      baseOptions,
      policy({ minComplexity: 4 }),
    );

    expect(result.length).toBe(baseOptions.length);
  });
});
