import { VerificationType } from "@bitwarden/common/auth/enums/verification-type";

import { isVerificationFilled } from "./verification-filled";

describe("isVerificationFilled", () => {
  it.each([null, undefined])("is false for %s", (value) => {
    expect(isVerificationFilled(value)).toBe(false);
  });

  it("is false when the secret is empty or missing", () => {
    expect(isVerificationFilled({ type: VerificationType.MasterPassword, secret: "" })).toBe(false);
    expect(isVerificationFilled({ type: VerificationType.Biometrics })).toBe(false);
  });

  it("is true once a secret is entered", () => {
    expect(isVerificationFilled({ type: VerificationType.MasterPassword, secret: "pw" })).toBe(
      true,
    );
    expect(isVerificationFilled({ type: VerificationType.OTP, secret: "123456" })).toBe(true);
  });
});
