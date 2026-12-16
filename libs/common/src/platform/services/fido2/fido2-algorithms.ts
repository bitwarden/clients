import { Fido2AlgorithmIdentifier } from "../../abstractions/fido2/fido2-authenticator.service.abstraction";

import { Alg } from "./ecdsa-utils";

/** WebCrypto curve names of the supported ECDSA keys. */
export type EcdsaCurve = "P-256" | "P-384" | "P-521";

export const Fido2AlgorithmCategory = Object.freeze({
  Category1: 1,
  Category2: 2,
} as const);
export type Fido2AlgorithmCategory =
  (typeof Fido2AlgorithmCategory)[keyof typeof Fido2AlgorithmCategory];

/** ECDSA parameters of a COSE algorithm. */
export interface EcdsaAlgorithm {
  /** COSE algorithm identifier. https://www.iana.org/assignments/cose/cose.xhtml#algorithms */
  id: Fido2AlgorithmIdentifier;
  curve: EcdsaCurve;
  hash: "SHA-256" | "SHA-384" | "SHA-512";
  /** COSE elliptic curve identifier. https://www.rfc-editor.org/rfc/rfc9053#section-7.1 */
  coseCurve: number;
  /** Byte length of each public key coordinate and of each signature half. */
  coordinateLength: number;
  sigAlg: Alg;
  category: Fido2AlgorithmCategory;
}

const EcdsaAlgorithms: EcdsaAlgorithm[] = [
  {
    id: Fido2AlgorithmIdentifier.ES256,
    curve: "P-256",
    hash: "SHA-256",
    coseCurve: 1,
    coordinateLength: 32,
    sigAlg: "ES256",
    category: Fido2AlgorithmCategory.Category1,
  },
  {
    id: Fido2AlgorithmIdentifier.ES384,
    curve: "P-384",
    hash: "SHA-384",
    coseCurve: 2,
    coordinateLength: 48,
    sigAlg: "ES384",
    category: Fido2AlgorithmCategory.Category2,
  },
  {
    id: Fido2AlgorithmIdentifier.ES512,
    curve: "P-521",
    hash: "SHA-512",
    coseCurve: 3,
    coordinateLength: 66,
    sigAlg: "ES512",
    category: Fido2AlgorithmCategory.Category2,
  },
];

/** Returns the algorithm for a COSE algorithm identifier, or `undefined` if unsupported. */
export function algorithmById(id: number): EcdsaAlgorithm | undefined {
  return EcdsaAlgorithms.find((a) => a.id === id);
}

const CategoryPreference: Fido2AlgorithmCategory[] = [
  Fido2AlgorithmCategory.Category2,
  Fido2AlgorithmCategory.Category1,
];

/**
 * Returns the algorithm to create a credential with: the first requested algorithm in category 2,
 * else the first in category 1, or `undefined` if none is supported.
 */
export function preferredAlgorithm(ids: number[]): EcdsaAlgorithm | undefined {
  const supported = ids.map((id) => algorithmById(id)).filter((a) => a !== undefined);

  for (const category of CategoryPreference) {
    const match = supported.find((a) => a.category === category);
    if (match !== undefined) {
      return match;
    }
  }

  return undefined;
}

/** Returns the algorithm for a stored credential's curve, or `undefined` if unsupported. */
export function algorithmByCurve(curve: string): EcdsaAlgorithm | undefined {
  return EcdsaAlgorithms.find((a) => a.curve === curve);
}
