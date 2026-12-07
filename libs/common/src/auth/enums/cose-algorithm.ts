/**
 * COSE algorithm identifiers of WebAuthn credential public keys, from the IANA COSE Algorithms registry.
 */
export const CoseAlgorithm = Object.freeze({
  EdDSA: -8,
  ES256: -7,
  ES384: -35,
  ES512: -36,
  PS256: -37,
  PS384: -38,
  PS512: -39,
  RS256: -257,
  RS384: -258,
  RS512: -259,
} as const);
export type CoseAlgorithm = (typeof CoseAlgorithm)[keyof typeof CoseAlgorithm];

/**
 * Type guard that checks whether an unknown value is a known {@link CoseAlgorithm}.
 *
 * @param value - The value to test, for example an algorithm read from an API response.
 * @returns `true` if `value` is one of the {@link CoseAlgorithm} values, narrowing the type accordingly.
 */
export function isCoseAlgorithm(value: unknown): value is CoseAlgorithm {
  return (Object.values(CoseAlgorithm) as number[]).includes(value as number);
}
