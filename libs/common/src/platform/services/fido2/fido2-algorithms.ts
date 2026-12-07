import { Fido2AlgorithmIdentifier } from "../../abstractions/fido2/fido2-authenticator.service.abstraction";

import { Alg } from "./ecdsa-utils";

/** WebCrypto curve names of the supported ECDSA keys. */
export type EcdsaCurve = "P-256" | "P-384";

/** ECDSA parameters of a COSE algorithm. */
export interface EcdsaAlgorithm {
  /** COSE algorithm identifier. https://www.iana.org/assignments/cose/cose.xhtml#algorithms */
  id: Fido2AlgorithmIdentifier;
  curve: EcdsaCurve;
  hash: "SHA-256" | "SHA-384";
  /** COSE elliptic curve identifier. https://www.rfc-editor.org/rfc/rfc9053#section-7.1 */
  coseCurve: number;
  /** Byte length of each public key coordinate and of each signature half. */
  coordinateLength: number;
  sigAlg: Alg;
}

const EcdsaAlgorithms: EcdsaAlgorithm[] = [
  {
    id: Fido2AlgorithmIdentifier.ES256,
    curve: "P-256",
    hash: "SHA-256",
    coseCurve: 1,
    coordinateLength: 32,
    sigAlg: "ES256",
  },
  {
    id: Fido2AlgorithmIdentifier.ES384,
    curve: "P-384",
    hash: "SHA-384",
    coseCurve: 2,
    coordinateLength: 48,
    sigAlg: "ES384",
  },
];

/** Returns the algorithm for a COSE algorithm identifier, or `undefined` if unsupported. */
export function algorithmById(id: number): EcdsaAlgorithm | undefined {
  return EcdsaAlgorithms.find((a) => a.id === id);
}

/** Returns the algorithm for a stored credential's curve, or `undefined` if unsupported. */
export function algorithmByCurve(curve: string): EcdsaAlgorithm | undefined {
  return EcdsaAlgorithms.find((a) => a.curve === curve);
}
