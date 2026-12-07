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
