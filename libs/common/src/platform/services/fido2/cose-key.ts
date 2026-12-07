/**
 * Labels of the COSE_Key parameters that all key types share.
 * https://www.rfc-editor.org/rfc/rfc9052#section-7.1
 */
export const CoseKeyCommonParameter = Object.freeze({
  KeyType: 1,
  Algorithm: 3,
} as const);
export type CoseKeyCommonParameter =
  (typeof CoseKeyCommonParameter)[keyof typeof CoseKeyCommonParameter];

/**
 * Labels of the EC2 key type parameters (elliptic curve key with x and y coordinates).
 * Negative labels are defined per key type, so these numbers mean something else in other key types.
 * https://www.rfc-editor.org/rfc/rfc9053#section-7.1.1
 */
export const CoseEc2KeyParameter = Object.freeze({
  Curve: -1,
  X: -2,
  Y: -3,
} as const);
export type CoseEc2KeyParameter = (typeof CoseEc2KeyParameter)[keyof typeof CoseEc2KeyParameter];

/**
 * Values of the COSE_Key key type parameter.
 * https://www.rfc-editor.org/rfc/rfc9053#section-7
 */
export const CoseKeyType = Object.freeze({
  Ec2: 2,
} as const);
export type CoseKeyType = (typeof CoseKeyType)[keyof typeof CoseKeyType];

/** A COSE_Key parameter: an integer label and its value, either an integer or a byte string. */
export type CoseKeyEntry = readonly [label: number, value: number | Uint8Array];

/**
 * Encodes COSE_Key parameters as a CBOR map in CTAP2 canonical form, the form that the credential
 * public key in authenticator data must use.
 * https://fidoalliance.org/specs/fido-v2.1-ps-20210615/fido-client-to-authenticator-protocol-v2.1-ps-errata-20220621.html#ctap2-canonical-cbor-encoding-form
 *
 * The map keys are sorted by this function, so the order of `entries` does not affect the output.
 *
 * The CBOR encoder in `cbor.ts` can't be used here: it writes map keys as text strings, and
 * COSE_Key labels are integers.
 *
 * @throws If a label appears more than once, if a label or integer value is not a safe integer,
 * or if a value is neither an integer nor a `Uint8Array`.
 */
export function encodeCoseKey(entries: readonly CoseKeyEntry[]): Uint8Array {
  const encodedEntries = entries.map(([label, value]) => ({
    label,
    encodedLabel: encodeInteger(label, `label ${label}`),
    encodedValue: encodeValue(value, label),
  }));

  // For integer keys, the CTAP2 canonical key order is the bytewise lexical order of the encoded
  // keys: the major type in the first byte puts positive keys before negative ones, and a longer
  // head has a larger first byte. A COSE_Key with labels 1, 3, -1, -2, -3 sorts in that order.
  encodedEntries.sort((a, b) => compareBytes(a.encodedLabel, b.encodedLabel));
  for (let i = 1; i < encodedEntries.length; i++) {
    if (compareBytes(encodedEntries[i - 1].encodedLabel, encodedEntries[i].encodedLabel) === 0) {
      throw new Error(
        `Cannot encode COSE key: label ${encodedEntries[i].label} appears more than once`,
      );
    }
  }

  return concatBytes([
    encodeHead(CborMajorType.Map, encodedEntries.length),
    ...encodedEntries.flatMap((entry) => [entry.encodedLabel, entry.encodedValue]),
  ]);
}

/** https://www.rfc-editor.org/rfc/rfc8949#section-3.1 */
const CborMajorType = Object.freeze({
  UnsignedInteger: 0,
  NegativeInteger: 1,
  ByteString: 2,
  Map: 5,
} as const);
type CborMajorType = (typeof CborMajorType)[keyof typeof CborMajorType];

/**
 * Additional information values (the low 5 bits of the first byte) saying how many bytes after the
 * first byte hold the argument. Arguments up to `LargestArgumentInFirstByte` are stored directly
 * in the additional information instead.
 * https://www.rfc-editor.org/rfc/rfc8949#section-3
 */
const CborArgumentSize = Object.freeze({
  OneByte: 24,
  TwoBytes: 25,
  FourBytes: 26,
  EightBytes: 27,
} as const);
const LargestArgumentInFirstByte = 23;

function encodeValue(value: number | Uint8Array, label: number): Uint8Array {
  if (typeof value === "number") {
    return encodeInteger(value, `value of label ${label}`);
  }
  if (value instanceof Uint8Array) {
    return concatBytes([encodeHead(CborMajorType.ByteString, value.length), value]);
  }
  throw new Error(
    `Cannot encode COSE key: value of label ${label} is neither an integer nor a Uint8Array`,
  );
}

/**
 * Encodes a safe integer as a CBOR unsigned (major type 0) or negative (major type 1) integer.
 * A negative integer n is stored as the argument -1 - n, so -1 is argument 0.
 *
 * @param description Names the integer in the error message, e.g. "label -2".
 */
function encodeInteger(value: number, description: string): Uint8Array {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Cannot encode COSE key: ${description} is not a safe integer`);
  }
  return value >= 0
    ? encodeHead(CborMajorType.UnsignedInteger, value)
    : encodeHead(CborMajorType.NegativeInteger, -1 - value);
}

/**
 * Encodes the first byte of a CBOR data item (major type and additional information) followed by
 * the argument in the fewest bytes possible, as CTAP2 canonical form requires.
 * https://www.rfc-editor.org/rfc/rfc8949#section-3
 */
function encodeHead(majorType: CborMajorType, argument: number): Uint8Array {
  const majorTypeBits = majorType << 5;
  if (argument <= LargestArgumentInFirstByte) {
    return Uint8Array.of(majorTypeBits | argument);
  }
  if (argument <= 0xff) {
    return Uint8Array.of(majorTypeBits | CborArgumentSize.OneByte, argument);
  }
  if (argument <= 0xffff) {
    const head = new Uint8Array(3);
    head[0] = majorTypeBits | CborArgumentSize.TwoBytes;
    new DataView(head.buffer).setUint16(1, argument);
    return head;
  }
  if (argument <= 0xffffffff) {
    const head = new Uint8Array(5);
    head[0] = majorTypeBits | CborArgumentSize.FourBytes;
    new DataView(head.buffer).setUint32(1, argument);
    return head;
  }

  // Safe integers are below 2^53, so the argument always fits in eight bytes. DataView only has a
  // 64-bit setter for BigInt, so the argument is written as two 32-bit halves.
  const head = new Uint8Array(9);
  head[0] = majorTypeBits | CborArgumentSize.EightBytes;
  const view = new DataView(head.buffer);
  view.setUint32(1, Math.floor(argument / 2 ** 32));
  view.setUint32(5, argument % 2 ** 32);
  return head;
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }
  return a.length - b.length;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
