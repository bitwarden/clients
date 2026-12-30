import { p1363ToDer } from "./ecdsa-utils";

describe("p1363ToDer", () => {
  let r: Uint8Array;
  let s: Uint8Array;

  describe("P-256", () => {
    beforeEach(() => {
      r = randomBytes(32);
      s = randomBytes(32);
    });

    it("should convert P1336 to DER when 'R' is positive and 'S' is positive", () => {
      r[0] = 0x14;
      s[0] = 0x32;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES256");

      expect(result).toEqual(new Uint8Array([0x30, 0x44, 0x02, 0x20, ...r, 0x02, 0x20, ...s]));
    });

    it("should convert P1336 to DER when 'R' is negative and 'S' is negative", () => {
      r[0] = 0x94;
      s[0] = 0xaa;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES256");

      expect(result).toEqual(
        new Uint8Array([0x30, 0x46, 0x02, 0x21, 0x00, ...r, 0x02, 0x21, 0x00, ...s]),
      );
    });

    it("should convert P1336 to DER when 'R' is negative and 'S' is positive", () => {
      r[0] = 0x94;
      s[0] = 0x32;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES256");

      expect(result).toEqual(
        new Uint8Array([0x30, 0x45, 0x02, 0x21, 0x00, ...r, 0x02, 0x20, ...s]),
      );
    });

    it("should convert P1336 to DER when 'R' is positive and 'S' is negative", () => {
      r[0] = 0x32;
      s[0] = 0x94;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES256");

      expect(result).toEqual(
        new Uint8Array([0x30, 0x45, 0x02, 0x20, ...r, 0x02, 0x21, 0x00, ...s]),
      );
    });

    it("should convert P1336 to DER when 'R' has leading zero and is negative and 'S' is positive", () => {
      r[0] = 0x00;
      r[1] = 0x94;
      s[0] = 0x32;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES256");

      expect(result).toEqual(
        new Uint8Array([0x30, 0x44, 0x02, 0x20, 0x00, ...r.slice(1), 0x02, 0x20, ...s]),
      );
    });

    it("should convert P1336 to DER when 'R' is positive and 'S' has leading zero and is negative ", () => {
      r[0] = 0x32;
      s[0] = 0x00;
      s[1] = 0x94;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES256");

      expect(result).toEqual(
        new Uint8Array([0x30, 0x44, 0x02, 0x20, ...r, 0x02, 0x20, 0x00, ...s.slice(1)]),
      );
    });
  });

  describe("P-384", () => {
    it("should convert ES384 P1363 to DER", () => {
      r = randomBytes(48);
      s = randomBytes(48);
      r[0] = 0x14;
      s[0] = 0x32;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES384");

      expect(result).toEqual(new Uint8Array([0x30, 0x64, 0x02, 0x30, ...r, 0x02, 0x30, ...s]));
    });

    it("should throw when the signature length does not match the algorithm", () => {
      const signature = randomBytes(64);

      expect(() => p1363ToDer(signature, "ES384")).toThrow(TypeError);
    });
  });

  describe("P-521", () => {
    beforeEach(() => {
      r = randomBytes(66);
      s = randomBytes(66);
    });

    // The P-256 tests exercise adding padding or setting the high bit for
    // ASN.1 encoding, and the P-384 tests exercise a diffferent length under 127 bytes, so
    // we need tests that exercises longer lengths of the total sequence of
    // bytes, as well as the weirdness of P-521 values not being a multiple of
    // 8, so it doesn't divide neatly into bytes.
    it("should convert ES512 P1363 to DER for 521-bit values of r and s", () => {
      r[0] = 0x01;
      s[0] = 0x01;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES512");

      expect(result).toEqual(
        new Uint8Array([0x30, 0x81, 0x88, 0x02, 0x42, ...r, 0x02, 0x42, ...s]),
      );
    });

    it("should convert ES512 P1363 to DER for 65-byte values of r and s", () => {
      r[0] = 0x00;
      r[1] = 0x14;
      s[0] = 0x00;
      s[1] = 0x32;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES512");

      expect(result).toEqual(
        new Uint8Array([0x30, 0x81, 0x86, 0x02, 0x41, ...r.slice(1), 0x02, 0x41, ...s.slice(1)]),
      );
    });

    it("should convert ES512 P1363 to DER for when MSB of r or s is positive but needs DER padding", () => {
      r[0] = 0x00;
      r[1] = 0x80;
      s[0] = 0x00;
      s[1] = 0x80;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES512");

      expect(result).toEqual(
        new Uint8Array([0x30, 0x81, 0x88, 0x02, 0x42, ...r, 0x02, 0x42, ...s]),
      );
    });

    it("should convert ES512 P1363 to DER when multiple bytes of padding must be stripped", () => {
      r[0] = 0x00;
      r[1] = 0x00;
      r[2] = 0x14;

      s[0] = 0x00;
      s[1] = 0x00;
      s[2] = 0x32;
      const signature = new Uint8Array([...r, ...s]);

      const result = p1363ToDer(signature, "ES512");

      expect(result).toEqual(
        new Uint8Array([0x30, 0x81, 0x84, 0x02, 0x40, ...r.slice(2), 0x02, 0x40, ...s.slice(2)]),
      );
    });

    it("should throw when the signature length does not match the algorithm", () => {
      const signature = randomBytes(64);

      expect(() => p1363ToDer(signature, "ES512")).toThrow(TypeError);
    });
  });
});

function randomBytes(length: number): Uint8Array {
  return new Uint8Array(Array.from({ length }, (_, k) => k % 255));
}
