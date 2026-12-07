import { CBOR } from "./cbor";
import {
  CoseEc2KeyParameter,
  CoseKeyCommonParameter,
  CoseKeyEntry,
  CoseKeyType,
  encodeCoseKey,
} from "./cose-key";

const ES256 = -7;
const ES384 = -35;
const CoseCurveP256 = 1;
const CoseCurveP384 = 2;

describe("encodeCoseKey", () => {
  describe("EC2 public keys", () => {
    it("encodes a P-256 key with the expected bytes", () => {
      const x = filledBytes(32, 0x10);
      const y = filledBytes(32, 0x80);

      const encoded = encodeCoseKey(ec2Entries(ES256, CoseCurveP256, x, y));

      expect(hex(encoded)).toBe("a5 01 02 03 26 20 01 21 58 20 " + hex(x) + " 22 58 20 " + hex(y));
    });

    it("encodes a P-384 key with the expected bytes", () => {
      const x = filledBytes(48, 0x10);
      const y = filledBytes(48, 0x80);

      const encoded = encodeCoseKey(ec2Entries(ES384, CoseCurveP384, x, y));

      expect(hex(encoded)).toBe(
        "a5 01 02 03 38 22 20 02 21 58 30 " + hex(x) + " 22 58 30 " + hex(y),
      );
    });

    it("produces the same bytes for every order of the entries", () => {
      const entries = ec2Entries(ES256, CoseCurveP256, filledBytes(32, 1), filledBytes(32, 2));
      const expected = encodeCoseKey(entries);

      for (const permutation of permutations(entries)) {
        expect(encodeCoseKey(permutation)).toEqual(expected);
      }
    });

    it("round-trips through an independent CBOR decoder and WebCrypto", async () => {
      const keyPair = await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-384" },
        true,
        ["sign", "verify"],
      );
      const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
      const x = base64UrlToBytes(jwk.x!);
      const y = base64UrlToBytes(jwk.y!);

      const decoded = decode(encodeCoseKey(ec2Entries(ES384, CoseCurveP384, x, y)));

      expect(decoded[CoseKeyCommonParameter.KeyType]).toBe(CoseKeyType.Ec2);
      expect(decoded[CoseKeyCommonParameter.Algorithm]).toBe(ES384);
      expect(decoded[CoseEc2KeyParameter.Curve]).toBe(CoseCurveP384);
      const imported = await crypto.subtle.importKey(
        "jwk",
        {
          kty: "EC",
          crv: "P-384",
          x: bytesToBase64Url(decoded[CoseEc2KeyParameter.X] as Uint8Array),
          y: bytesToBase64Url(decoded[CoseEc2KeyParameter.Y] as Uint8Array),
        },
        { name: "ECDSA", namedCurve: "P-384" },
        true,
        ["verify"],
      );
      expect(await crypto.subtle.exportKey("jwk", imported)).toMatchObject({ x: jwk.x, y: jwk.y });
    });
  });

  describe("integer heads", () => {
    it.each([
      [0, "00"],
      [23, "17"],
      [24, "18 18"],
      [255, "18 ff"],
      [256, "19 01 00"],
      [65535, "19 ff ff"],
      [65536, "1a 00 01 00 00"],
      [2 ** 32 - 1, "1a ff ff ff ff"],
      [2 ** 32, "1b 00 00 00 01 00 00 00 00"],
      [Number.MAX_SAFE_INTEGER, "1b 00 1f ff ff ff ff ff ff"],
      [-1, "20"],
      [-24, "37"],
      [-25, "38 18"],
      [-256, "38 ff"],
      [-257, "39 01 00"],
      [-65536, "39 ff ff"],
      [-65537, "3a 00 01 00 00"],
      [-(2 ** 32) - 1, "3b 00 00 00 01 00 00 00 00"],
      [-Number.MAX_SAFE_INTEGER, "3b 00 1f ff ff ff ff ff fe"],
    ])("encodes %d as %s, both as a label and as a value", (integer, expected) => {
      expect(hex(encodeCoseKey([[integer, 0]]))).toBe(`a1 ${expected} 00`);
      expect(hex(encodeCoseKey([[0, integer]]))).toBe(`a1 00 ${expected}`);
      expect(decode(encodeCoseKey([[integer, integer]]))[integer]).toBe(integer);
    });

    it("encodes negative zero as zero", () => {
      expect(hex(encodeCoseKey([[-0, -0]]))).toBe("a1 00 00");
    });
  });

  describe("byte strings", () => {
    it.each([
      [0, "40"],
      [23, "57"],
      [24, "58 18"],
      [255, "58 ff"],
      [256, "59 01 00"],
      [1312, "59 05 20"],
      [65535, "59 ff ff"],
      [65536, "5a 00 01 00 00"],
    ])("encodes a %d byte string with the head %s", (length, expectedHead) => {
      const bytes = filledBytes(length, 0xab);

      const encoded = encodeCoseKey([[1, bytes]]);

      const headLength = expectedHead.split(" ").length;
      expect(hex(encoded.subarray(0, 2 + headLength))).toBe(`a1 01 ${expectedHead}`);
      expect(encoded.length).toBe(2 + headLength + length);
      expect(encoded.subarray(2 + headLength)).toEqual(bytes);
      expect(decode(encoded)[1]).toEqual(bytes);
    });

    it("encodes a byte string that is a view into a larger buffer", () => {
      const buffer = Uint8Array.of(0xff, 0x01, 0x02, 0xff);

      expect(hex(encodeCoseKey([[1, buffer.subarray(1, 3)]]))).toBe("a1 01 42 01 02");
    });
  });

  describe("map", () => {
    it("encodes an empty map", () => {
      expect(hex(encodeCoseKey([]))).toBe("a0");
    });

    it("uses a one byte length for a map of 24 entries", () => {
      const entries: CoseKeyEntry[] = Array.from({ length: 24 }, (_, i) => [i, 0]);

      expect(hex(encodeCoseKey(entries).subarray(0, 2))).toBe("b8 18");
    });

    it("sorts keys in CTAP2 canonical order", () => {
      // Lower major type first (positive before negative), then shorter encoding first, then bytewise.
      const labels = [-257, -25, -24, -1, 256, 255, 24, 23, 0];

      const decodedOrder = keyOrder(encodeCoseKey(labels.map((label) => [label, 0])));

      expect(decodedOrder).toEqual([0, 23, 24, 255, 256, -1, -24, -25, -257]);
    });

    it("sorts a positive key with a longer encoding before a shorter negative key", () => {
      // 24 encodes as 18 18 and -1 as 20: major type decides before length.
      expect(
        hex(
          encodeCoseKey([
            [-1, 0],
            [24, 0],
          ]),
        ),
      ).toBe("a2 18 18 00 20 00");
    });
  });

  describe("invalid input", () => {
    it("throws for a duplicate label", () => {
      expect(() =>
        encodeCoseKey([
          [-1, 1],
          [3, -7],
          [-1, 2],
        ]),
      ).toThrow("Cannot encode COSE key: label -1 appears more than once");
    });

    it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, -(2 ** 53)])(
      "throws for the label %d",
      (label) => {
        expect(() => encodeCoseKey([[label, 0]])).toThrow(
          `Cannot encode COSE key: label ${label} is not a safe integer`,
        );
      },
    );

    it.each([1.5, Number.NaN, Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, -(2 ** 53)])(
      "throws for the integer value %d",
      (value) => {
        expect(() => encodeCoseKey([[3, value]])).toThrow(
          "Cannot encode COSE key: value of label 3 is not a safe integer",
        );
      },
    );

    it.each([
      ["a string", "abc"],
      ["an array", [1, 2]],
      ["an ArrayBuffer", new ArrayBuffer(2)],
      ["null", null],
      ["undefined", undefined],
    ])("throws for %s as a value", (_, value) => {
      expect(() => encodeCoseKey([[-2, value as unknown as Uint8Array]])).toThrow(
        "Cannot encode COSE key: value of label -2 is neither an integer nor a Uint8Array",
      );
    });
  });
});

function ec2Entries(alg: number, curve: number, x: Uint8Array, y: Uint8Array): CoseKeyEntry[] {
  return [
    [CoseKeyCommonParameter.KeyType, CoseKeyType.Ec2],
    [CoseKeyCommonParameter.Algorithm, alg],
    [CoseEc2KeyParameter.Curve, curve],
    [CoseEc2KeyParameter.X, x],
    [CoseEc2KeyParameter.Y, y],
  ];
}

/** Decodes with the vendored cbor-redux decoder, which turns integer map keys into object properties. */
function decode(encoded: Uint8Array): Record<number, number | Uint8Array> {
  return CBOR.decode(encoded.slice().buffer);
}

/** Labels in the order they appear in an encoded map whose values are all the integer 0. */
function keyOrder(encoded: Uint8Array): number[] {
  const labels: number[] = [];
  const mapLength = Object.keys(decode(encoded)).length;
  let offset = 1;
  for (let i = 0; i < mapLength; i++) {
    const headLength = [1, 2, 3, 5, 9][Math.max(0, (encoded[offset] & 0x1f) - 23)];
    labels.push(CBOR.decode(encoded.slice(offset, offset + headLength).buffer));
    offset += headLength + 1;
  }
  return labels;
}

function filledBytes(length: number, start: number): Uint8Array {
  return Uint8Array.from({ length }, (_, i) => (start + i) & 0xff);
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) {
    return [items];
  }
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

function base64UrlToBytes(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64url"));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}
