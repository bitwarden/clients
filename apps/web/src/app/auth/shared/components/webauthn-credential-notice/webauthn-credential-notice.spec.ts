import { hasWebauthnCredentialNotice } from "./webauthn-credential-notice";

describe("hasWebauthnCredentialNotice", () => {
  it("returns true for an algorithm with a notice", () => {
    expect(hasWebauthnCredentialNotice(-7)).toBe(true);
  });

  it.each([-8, -35, -36, -37, -38, -39, -257, -258, -259])(
    "returns false for algorithm %d",
    (algorithm) => {
      expect(hasWebauthnCredentialNotice(algorithm)).toBe(false);
    },
  );

  it.each([null, undefined])("returns false when the algorithm is %p", (algorithm) => {
    expect(hasWebauthnCredentialNotice(algorithm)).toBe(false);
  });
});
