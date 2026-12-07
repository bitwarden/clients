import { CoseAlgorithm } from "@bitwarden/common/auth/enums/cose-algorithm";

import { hasWebauthnCredentialNotice } from "./webauthn-credential-notice";

describe("hasWebauthnCredentialNotice", () => {
  const algorithmsWithNotice: CoseAlgorithm[] = [CoseAlgorithm.ES256, CoseAlgorithm.EdDSA];

  it.each(algorithmsWithNotice)("returns true for algorithm %d", (algorithm) => {
    expect(hasWebauthnCredentialNotice(algorithm)).toBe(true);
  });

  it.each(
    Object.values(CoseAlgorithm).filter((algorithm) => !algorithmsWithNotice.includes(algorithm)),
  )("returns false for algorithm %d", (algorithm) => {
    expect(hasWebauthnCredentialNotice(algorithm)).toBe(false);
  });

  it.each([null, undefined])("returns false when the algorithm is %p", (algorithm) => {
    expect(hasWebauthnCredentialNotice(algorithm)).toBe(false);
  });
});
