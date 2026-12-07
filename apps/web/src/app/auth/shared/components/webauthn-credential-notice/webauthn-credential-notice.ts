import { CoseAlgorithm } from "@bitwarden/common/auth/enums/cose-algorithm";

/**
 * Algorithms of the WebAuthn credentials that show a notice next to their name.
 */
const ALGORITHMS_WITH_NOTICE: ReadonlySet<CoseAlgorithm> = new Set<CoseAlgorithm>([
  CoseAlgorithm.ES256,
  CoseAlgorithm.EdDSA,
]);

/**
 * Returns whether a WebAuthn credential shows a notice next to its name.
 *
 * @param algorithm The algorithm of the credential public key, or `null` or `undefined` when it is not known. The
 * function returns `false` when the algorithm is not known.
 */
export function hasWebauthnCredentialNotice(algorithm: CoseAlgorithm | null | undefined): boolean {
  return algorithm != null && ALGORITHMS_WITH_NOTICE.has(algorithm);
}
