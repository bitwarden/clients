/** A decoded CBOR value. Maps keep their integer keys, so COSE labels such as -1 survive. */
export type CborValue =
  number | string | boolean | null | Uint8Array | CborValue[] | Map<number | string, CborValue>;

// Major types. https://www.rfc-editor.org/rfc/rfc8949#section-3.1
const MajorType = Object.freeze({
  UnsignedInt: 0,
  NegativeInt: 1,
  ByteString: 2,
  TextString: 3,
  Array: 4,
  Map: 5,
  Simple: 7,
} as const);

// Simple values. https://www.rfc-editor.org/rfc/rfc8949#section-3.3
const SimpleFalse = 20;
const SimpleTrue = 21;
const SimpleNull = 22;

const DirectArgumentLimit = 24;

/**
 * Decodes the first CBOR item in `bytes`. Returns it with the number of bytes it took, so
 * trailing data, such as the extensions after a COSE key in authenticator data, can follow.
 * Covers what WebAuthn uses: integers, byte and text strings, arrays, maps and simple values.
 */
export function decodeCbor(bytes: Uint8Array): { value: CborValue; length: number } {
  let offset = 0;

  const readArgument = (info: number): number => {
    if (info < DirectArgumentLimit) {
      return info;
    }

    // 24..27: the argument follows in 1, 2, 4 or 8 bytes.
    const size = 1 << (info - DirectArgumentLimit);
    let argument = 0;
    for (let i = 0; i < size; i++) {
      argument = argument * 256 + bytes[offset++];
    }
    return argument;
  };

  const readItem = (): CborValue => {
    const initial = bytes[offset++];
    const majorType = initial >> 5;
    const argument = readArgument(initial & 0x1f);

    switch (majorType) {
      case MajorType.UnsignedInt:
        return argument;
      case MajorType.NegativeInt:
        return -1 - argument;
      case MajorType.ByteString:
        offset += argument;
        return bytes.slice(offset - argument, offset);
      case MajorType.TextString:
        offset += argument;
        return new TextDecoder().decode(bytes.slice(offset - argument, offset));
      case MajorType.Array:
        return Array.from({ length: argument }, readItem);
      case MajorType.Map: {
        const map = new Map<number | string, CborValue>();
        for (let i = 0; i < argument; i++) {
          const key = readItem();
          if (typeof key !== "number" && typeof key !== "string") {
            throw new Error("Unsupported CBOR map key");
          }
          map.set(key, readItem());
        }
        return map;
      }
      case MajorType.Simple:
        if (argument === SimpleFalse || argument === SimpleTrue) {
          return argument === SimpleTrue;
        }
        if (argument === SimpleNull) {
          return null;
        }
        throw new Error(`Unsupported CBOR simple value ${argument}`);
      default:
        throw new Error(`Unsupported CBOR major type ${majorType}`);
    }
  };

  const value = readItem();
  return { value, length: offset };
}
