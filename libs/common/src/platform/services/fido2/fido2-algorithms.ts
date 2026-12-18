import { MlDsaParameterSet, PureCrypto } from "@bitwarden/sdk-internal";

import { Fido2CredentialView } from "../../../vault/models/view/fido2-credential.view";
import { Fido2AlgorithmIdentifier } from "../../abstractions/fido2/fido2-authenticator.service.abstraction";
import { SdkLoadService } from "../../abstractions/sdk/sdk-load.service";
import { Utils } from "../../misc/utils";

import { Alg, p1363ToDer } from "./ecdsa-utils";

export const Fido2AlgorithmCategory = Object.freeze({
  Category1: 1,
  Category2: 2,
} as const);
export type Fido2AlgorithmCategory =
  (typeof Fido2AlgorithmCategory)[keyof typeof Fido2AlgorithmCategory];

/** Key material of a new credential. */
export interface Fido2KeyPair {
  /** PKCS#8 DER. */
  privateKey: Uint8Array<ArrayBuffer>;
  /** `SubjectPublicKeyInfo` DER. */
  publicKey: Uint8Array<ArrayBuffer>;
  /** COSE_Key in CTAP2 canonical CBOR. */
  coseKey: Uint8Array<ArrayBuffer>;
}

/** A COSE signature algorithm the authenticator creates credentials for and signs with. */
export interface Fido2Algorithm {
  /** COSE algorithm identifier. https://www.iana.org/assignments/cose/cose.xhtml#algorithms */
  id: Fido2AlgorithmIdentifier;
  category: Fido2AlgorithmCategory;
  keyAlgorithm: Fido2CredentialView["keyAlgorithm"];
  keyCurve: Fido2CredentialView["keyCurve"];
  generate(): Promise<Fido2KeyPair>;
  /** Signs `data` with a PKCS#8 private key. Returns the signature in WebAuthn format. */
  sign(
    privateKey: Uint8Array<ArrayBuffer>,
    data: Uint8Array<ArrayBuffer>,
  ): Promise<Uint8Array<ArrayBuffer>>;
}

// CBOR encoding constants. https://www.rfc-editor.org/rfc/rfc8949#section-3
const CborNegativeIntMajorType = 0x20;
const CborOneByteArgument = 24;
const CborDirectArgumentLimit = 24;
const CborMapOf3 = 0xa3;
const CborMapOf5 = 0xa5;
const CborByteStringOneByteLength = 0x58;
const CborByteStringTwoByteLength = 0x59;

// COSE key types. https://www.iana.org/assignments/cose/cose.xhtml#key-type
const CoseKeyTypeEc2 = 0x02;
const CoseKeyTypeAkp = 0x07;

const EcdsaKeyUsages: KeyUsage[] = ["sign"];

interface EcdsaParams {
  id: Fido2AlgorithmIdentifier;
  category: Fido2AlgorithmCategory;
  curve: "P-256" | "P-384" | "P-521";
  hash: "SHA-256" | "SHA-384" | "SHA-512";
  /** COSE elliptic curve identifier. https://www.rfc-editor.org/rfc/rfc9053#section-7.1 */
  coseCurve: number;
  /** Byte length of each public key coordinate. */
  coordinateLength: number;
  sigAlg: Alg;
}

/** ECDSA through WebCrypto, with DER signatures. */
function ecdsa(params: EcdsaParams): Fido2Algorithm {
  return {
    id: params.id,
    category: params.category,
    keyAlgorithm: "ECDSA",
    keyCurve: params.curve,

    async generate() {
      const keyPair = await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: params.curve },
        true,
        EcdsaKeyUsages,
      );

      return {
        privateKey: new Uint8Array(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)),
        publicKey: new Uint8Array(await crypto.subtle.exportKey("spki", keyPair.publicKey)),
        coseKey: await encodeEc2CoseKey(keyPair.publicKey, params),
      };
    },

    async sign(privateKey, data) {
      const key = await crypto.subtle.importKey(
        "pkcs8",
        privateKey,
        { name: "ECDSA", namedCurve: params.curve },
        false,
        EcdsaKeyUsages,
      );
      const p1363Signature = new Uint8Array(
        await crypto.subtle.sign({ name: "ECDSA", hash: { name: params.hash } }, key, data),
      );

      return p1363ToDer(p1363Signature, params.sigAlg);
    },
  };
}

/**
 * Encodes an EC2 public key as a COSE_Key.
 * https://www.rfc-editor.org/rfc/rfc9053#section-7.1.1
 *
 * P-256 example: a5 01 02 03 26 20 01 21 58 20 <x> 22 58 20 <y>
 *                {1: 2, 3: -7, -1: 1, -2: x, -3: y}
 */
async function encodeEc2CoseKey(publicKey: CryptoKey, params: EcdsaParams) {
  const jwk = await crypto.subtle.exportKey("jwk", publicKey);
  if (jwk.x === undefined || jwk.y === undefined) {
    throw new Error("Public key has no coordinates");
  }

  const x = Utils.fromUrlB64ToArray(jwk.x);
  const y = Utils.fromUrlB64ToArray(jwk.y);
  if (x.length !== params.coordinateLength || y.length !== params.coordinateLength) {
    throw new Error("Unexpected public key coordinate length");
  }

  // `cbor-redux` can't encode CTAP2 canonical CBOR, so the map is built by hand.
  // Keys sort by their encoded bytes: 1, 3, -1, -2, -3.
  const coordinateHeader = [CborByteStringOneByteLength, params.coordinateLength];
  return new Uint8Array([
    CborMapOf5,
    ...[0x01, CoseKeyTypeEc2],
    ...[0x03, ...cborNegativeInt(params.id)],
    ...[0x20, params.coseCurve],
    ...[0x21, ...coordinateHeader, ...x],
    ...[0x22, ...coordinateHeader, ...y],
  ]);
}

interface MlDsaParams {
  id: Fido2AlgorithmIdentifier;
  keyAlgorithm: Fido2CredentialView["keyAlgorithm"];
  parameterSet: MlDsaParameterSet;
  /** https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.204.pdf Table 2 */
  publicKeyLength: number;
}

/** ML-DSA through the SDK, with raw signatures. */
function mlDsa(params: MlDsaParams): Fido2Algorithm {
  return {
    id: params.id,
    category: Fido2AlgorithmCategory.Category2,
    keyAlgorithm: params.keyAlgorithm,
    // ML-DSA has no curve.
    keyCurve: "",

    async generate() {
      await SdkLoadService.Ready;
      const keyPair = PureCrypto.ml_dsa_generate(params.parameterSet);
      try {
        return {
          privateKey: new Uint8Array(keyPair.private_key()),
          publicKey: new Uint8Array(keyPair.public_key_spki()),
          coseKey: encodeAkpCoseKey(params, new Uint8Array(keyPair.public_key())),
        };
      } finally {
        keyPair.free();
      }
    },

    async sign(privateKey, data) {
      await SdkLoadService.Ready;
      return new Uint8Array(PureCrypto.ml_dsa_sign(privateKey, data));
    },
  };
}

/**
 * Encodes an ML-DSA public key as an AKP COSE_Key.
 * https://datatracker.ietf.org/doc/draft-ietf-cose-dilithium/
 *
 * ML-DSA-44: a3 01 07 03 38 2f 20 59 05 20 <pub>  {1: 7, 3: -48, -1: pub}
 * ML-DSA-65: a3 01 07 03 38 30 20 59 07 a0 <pub>  {1: 7, 3: -49, -1: pub}
 * ML-DSA-87: a3 01 07 03 38 31 20 59 0a 20 <pub>  {1: 7, 3: -50, -1: pub}
 */
function encodeAkpCoseKey(params: MlDsaParams, publicKey: Uint8Array) {
  if (publicKey.length !== params.publicKeyLength) {
    throw new Error("Unexpected public key length");
  }

  return new Uint8Array([
    CborMapOf3,
    ...[0x01, CoseKeyTypeAkp],
    ...[0x03, ...cborNegativeInt(params.id)],
    ...[0x20, CborByteStringTwoByteLength, publicKey.length >> 8, publicKey.length & 0xff],
    ...publicKey,
  ]);
}

/** CBOR major type 1 for -1..-256. Example: -7 → [0x26], -48 → [0x38, 0x2f]. */
function cborNegativeInt(value: number): number[] {
  const argument = -1 - value;
  if (argument < CborDirectArgumentLimit) {
    return [CborNegativeIntMajorType | argument];
  }
  return [CborNegativeIntMajorType | CborOneByteArgument, argument];
}

const Algorithms: Fido2Algorithm[] = [
  ecdsa({
    id: Fido2AlgorithmIdentifier.ES256,
    category: Fido2AlgorithmCategory.Category1,
    curve: "P-256",
    hash: "SHA-256",
    coseCurve: 1,
    coordinateLength: 32,
    sigAlg: "ES256",
  }),
  ecdsa({
    id: Fido2AlgorithmIdentifier.ES384,
    category: Fido2AlgorithmCategory.Category2,
    curve: "P-384",
    hash: "SHA-384",
    coseCurve: 2,
    coordinateLength: 48,
    sigAlg: "ES384",
  }),
  ecdsa({
    id: Fido2AlgorithmIdentifier.ES512,
    category: Fido2AlgorithmCategory.Category2,
    curve: "P-521",
    hash: "SHA-512",
    coseCurve: 3,
    coordinateLength: 66,
    sigAlg: "ES512",
  }),
  mlDsa({
    id: Fido2AlgorithmIdentifier.MLDSA44,
    keyAlgorithm: "ML-DSA-44",
    parameterSet: MlDsaParameterSet.MlDsa44,
    publicKeyLength: 1312,
  }),
  mlDsa({
    id: Fido2AlgorithmIdentifier.MLDSA65,
    keyAlgorithm: "ML-DSA-65",
    parameterSet: MlDsaParameterSet.MlDsa65,
    publicKeyLength: 1952,
  }),
  mlDsa({
    id: Fido2AlgorithmIdentifier.MLDSA87,
    keyAlgorithm: "ML-DSA-87",
    parameterSet: MlDsaParameterSet.MlDsa87,
    publicKeyLength: 2592,
  }),
];

/** Returns the algorithm for a COSE algorithm identifier, or `undefined` if unsupported. */
export function algorithmById(id: number): Fido2Algorithm | undefined {
  return Algorithms.find((a) => a.id === id);
}

const CategoryPreference: Fido2AlgorithmCategory[] = [
  Fido2AlgorithmCategory.Category2,
  Fido2AlgorithmCategory.Category1,
];

/**
 * Returns the algorithm to create a credential with: the first requested algorithm in category 2,
 * else the first in category 1, or `undefined` if none is supported.
 */
export function preferredAlgorithm(ids: number[]): Fido2Algorithm | undefined {
  const supported = ids.map((id) => algorithmById(id)).filter((a) => a !== undefined);

  for (const category of CategoryPreference) {
    const match = supported.find((a) => a.category === category);
    if (match !== undefined) {
      return match;
    }
  }

  return undefined;
}

/** Returns the algorithm for a stored credential's key algorithm and curve, or `undefined` if unsupported. */
export function algorithmByKey(keyAlgorithm: string, keyCurve: string): Fido2Algorithm | undefined {
  return Algorithms.find((a) => a.keyAlgorithm === keyAlgorithm && a.keyCurve === keyCurve);
}
