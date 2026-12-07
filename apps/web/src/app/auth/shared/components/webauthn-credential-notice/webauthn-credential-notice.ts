import { CoseAlgorithm } from "@bitwarden/common/auth/enums/cose-algorithm";

/**
 * Algorithms of the WebAuthn credentials that show a notice next to their name.
 */
const ALGORITHMS_WITH_NOTICE: ReadonlySet<number> = new Set<number>([
  CoseAlgorithm.ES256,
  CoseAlgorithm.EdDSA,
]);

/**
 * Returns whether a WebAuthn credential shows a notice next to its name.
 *
 * @param algorithm The COSE algorithm identifier of the credential public key. A server that does not send the
 * algorithm gives `undefined`, and a key without a readable algorithm gives `null`. The function returns `false` for
 * both.
 */
export function hasWebauthnCredentialNotice(algorithm: number | null | undefined): boolean {
  return algorithm != null && ALGORITHMS_WITH_NOTICE.has(algorithm);
}
