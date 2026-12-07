import { CoseAlgorithm } from "@bitwarden/common/auth/enums/cose-algorithm";

import { hasWebauthnCredentialNotice } from "./webauthn-credential-notice";

describe("hasWebauthnCredentialNotice", () => {
  it("returns true for an algorithm with a notice", () => {
    expect(hasWebauthnCredentialNotice(CoseAlgorithm.ES256)).toBe(true);
  });

  it.each(Object.values(CoseAlgorithm).filter((algorithm) => algorithm !== CoseAlgorithm.ES256))(
    "returns false for algorithm %d",
    (algorithm) => {
      expect(hasWebauthnCredentialNotice(algorithm)).toBe(false);
    },
  );

  it.each([null, undefined])("returns false when the algorithm is %p", (algorithm) => {
    expect(hasWebauthnCredentialNotice(algorithm)).toBe(false);
  });
});
