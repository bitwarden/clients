import * as path from "path";

import { Utils } from "./utils";

describe("Utils Service", () => {
  describe("isGuid", () => {
    it("is false when null", () => {
      expect(Utils.isGuid(null)).toBe(false);
    });

    it("is false when undefined", () => {
      expect(Utils.isGuid(undefined)).toBe(false);
    });

    it("is false when empty", () => {
      expect(Utils.isGuid("")).toBe(false);
    });

    it("is false when not a string", () => {
      expect(Utils.isGuid(123 as any)).toBe(false);
    });

    it("is false when not a guid", () => {
      expect(Utils.isGuid("not a guid")).toBe(false);
    });

    it("is true when a guid", () => {
      // we use a limited guid scope in which all zeroes is invalid
      expect(Utils.isGuid("00000000-0000-1000-8000-000000000000")).toBe(true);
    });
  });

  describe("getDomain", () => {
    it("should fail for invalid urls", () => {
      expect(Utils.getDomain(null)).toBeNull();
      expect(Utils.getDomain(undefined)).toBeNull();
      expect(Utils.getDomain(" ")).toBeNull();
      expect(Utils.getDomain('https://bit!:"_&ward.com')).toBeNull();
      expect(Utils.getDomain("bitwarden")).toBeNull();
    });

    it("should fail for data urls", () => {
      expect(Utils.getDomain("data:image/jpeg;base64,AAA")).toBeNull();
    });

    it("should fail for about urls", () => {
      expect(Utils.getDomain("about")).toBeNull();
      expect(Utils.getDomain("about:")).toBeNull();
      expect(Utils.getDomain("about:blank")).toBeNull();
    });

    it("should fail for file url", () => {
      expect(Utils.getDomain("file:///C://somefolder/form.pdf")).toBeNull();
    });

    it("should handle urls without protocol", () => {
      expect(Utils.getDomain("bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getDomain("wrong://bitwarden.com")).toBe("bitwarden.com");
    });

    it("should handle valid urls", () => {
      expect(Utils.getDomain("bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getDomain("http://bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getDomain("https://bitwarden.com")).toBe("bitwarden.com");

      expect(Utils.getDomain("www.bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getDomain("http://www.bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getDomain("https://www.bitwarden.com")).toBe("bitwarden.com");

      expect(Utils.getDomain("vault.bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getDomain("http://vault.bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getDomain("https://vault.bitwarden.com")).toBe("bitwarden.com");

      expect(Utils.getDomain("www.vault.bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getDomain("http://www.vault.bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getDomain("https://www.vault.bitwarden.com")).toBe("bitwarden.com");

      expect(
        Utils.getDomain("user:password@bitwarden.com:8080/password/sites?and&query#hash"),
      ).toBe("bitwarden.com");
      expect(
        Utils.getDomain("http://user:password@bitwarden.com:8080/password/sites?and&query#hash"),
      ).toBe("bitwarden.com");
      expect(
        Utils.getDomain("https://user:password@bitwarden.com:8080/password/sites?and&query#hash"),
      ).toBe("bitwarden.com");

      expect(Utils.getDomain("bitwarden.unknown")).toBe("bitwarden.unknown");
      expect(Utils.getDomain("http://bitwarden.unknown")).toBe("bitwarden.unknown");
      expect(Utils.getDomain("https://bitwarden.unknown")).toBe("bitwarden.unknown");
    });

    it("should handle valid urls with an underscore in subdomain", () => {
      expect(Utils.getDomain("my_vault.bitwarden.com/")).toBe("bitwarden.com");
      expect(Utils.getDomain("http://my_vault.bitwarden.com/")).toBe("bitwarden.com");
      expect(Utils.getDomain("https://my_vault.bitwarden.com/")).toBe("bitwarden.com");
    });

    it("should support urls containing umlauts", () => {
      expect(Utils.getDomain("bütwarden.com")).toBe("bütwarden.com");
      expect(Utils.getDomain("http://bütwarden.com")).toBe("bütwarden.com");
      expect(Utils.getDomain("https://bütwarden.com")).toBe("bütwarden.com");

      expect(Utils.getDomain("subdomain.bütwarden.com")).toBe("bütwarden.com");
      expect(Utils.getDomain("http://subdomain.bütwarden.com")).toBe("bütwarden.com");
      expect(Utils.getDomain("https://subdomain.bütwarden.com")).toBe("bütwarden.com");
    });

    it("should support punycode urls", () => {
      expect(Utils.getDomain("xn--btwarden-65a.com")).toBe("xn--btwarden-65a.com");
      expect(Utils.getDomain("xn--btwarden-65a.com")).toBe("xn--btwarden-65a.com");
      expect(Utils.getDomain("xn--btwarden-65a.com")).toBe("xn--btwarden-65a.com");

      expect(Utils.getDomain("subdomain.xn--btwarden-65a.com")).toBe("xn--btwarden-65a.com");
      expect(Utils.getDomain("http://subdomain.xn--btwarden-65a.com")).toBe("xn--btwarden-65a.com");
      expect(Utils.getDomain("https://subdomain.xn--btwarden-65a.com")).toBe(
        "xn--btwarden-65a.com",
      );
    });

    it("should support localhost", () => {
      expect(Utils.getDomain("localhost")).toBe("localhost");
      expect(Utils.getDomain("http://localhost")).toBe("localhost");
      expect(Utils.getDomain("https://localhost")).toBe("localhost");
    });

    it("should support localhost with subdomain", () => {
      expect(Utils.getDomain("subdomain.localhost")).toBe("localhost");
      expect(Utils.getDomain("http://subdomain.localhost")).toBe("localhost");
      expect(Utils.getDomain("https://subdomain.localhost")).toBe("localhost");
    });

    it("should support IPv4", () => {
      expect(Utils.getDomain("192.168.1.1")).toBe("192.168.1.1");
      expect(Utils.getDomain("http://192.168.1.1")).toBe("192.168.1.1");
      expect(Utils.getDomain("https://192.168.1.1")).toBe("192.168.1.1");
    });

    it("should support IPv6", () => {
      expect(Utils.getDomain("[2620:fe::fe]")).toBe("2620:fe::fe");
      expect(Utils.getDomain("http://[2620:fe::fe]")).toBe("2620:fe::fe");
      expect(Utils.getDomain("https://[2620:fe::fe]")).toBe("2620:fe::fe");
    });

    it("should reject invalid hostnames", () => {
      expect(Utils.getDomain("https://mywebsite.com$.mywebsite.com")).toBeNull();
      expect(Utils.getDomain("https://mywebsite.com!.mywebsite.com")).toBeNull();
    });
  });

  describe("getHostname", () => {
    it("should fail for invalid urls", () => {
      expect(Utils.getHostname(null)).toBeNull();
      expect(Utils.getHostname(undefined)).toBeNull();
      expect(Utils.getHostname(" ")).toBeNull();
      expect(Utils.getHostname('https://bit!:"_&ward.com')).toBeNull();
    });

    it("should not treat '!' in query string as an invalid url", () => {
      expect(Utils.getHostname("http://localhost:8080?a=!")).toBe("localhost");
      expect(Utils.getHostname("https://bitwarden.com?q=!")).toBe("bitwarden.com");
    });

    it("should fail for data urls", () => {
      expect(Utils.getHostname("data:image/jpeg;base64,AAA")).toBeNull();
    });

    it("should fail for about urls", () => {
      expect(Utils.getHostname("about")).toBe("about");
      expect(Utils.getHostname("about:")).toBeNull();
      expect(Utils.getHostname("about:blank")).toBeNull();
    });

    it("should fail for file url", () => {
      expect(Utils.getHostname("file:///C:/somefolder/form.pdf")).toBeNull();
    });

    it("should handle valid urls", () => {
      expect(Utils.getHostname("bitwarden")).toBe("bitwarden");
      expect(Utils.getHostname("http://bitwarden")).toBe("bitwarden");
      expect(Utils.getHostname("https://bitwarden")).toBe("bitwarden");

      expect(Utils.getHostname("bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getHostname("http://bitwarden.com")).toBe("bitwarden.com");
      expect(Utils.getHostname("https://bitwarden.com")).toBe("bitwarden.com");

      expect(Utils.getHostname("www.bitwarden.com")).toBe("www.bitwarden.com");
      expect(Utils.getHostname("http://www.bitwarden.com")).toBe("www.bitwarden.com");
      expect(Utils.getHostname("https://www.bitwarden.com")).toBe("www.bitwarden.com");

      expect(Utils.getHostname("vault.bitwarden.com")).toBe("vault.bitwarden.com");
      expect(Utils.getHostname("http://vault.bitwarden.com")).toBe("vault.bitwarden.com");
      expect(Utils.getHostname("https://vault.bitwarden.com")).toBe("vault.bitwarden.com");

      expect(Utils.getHostname("www.vault.bitwarden.com")).toBe("www.vault.bitwarden.com");
      expect(Utils.getHostname("http://www.vault.bitwarden.com")).toBe("www.vault.bitwarden.com");
      expect(Utils.getHostname("https://www.vault.bitwarden.com")).toBe("www.vault.bitwarden.com");

      expect(
        Utils.getHostname("user:password@bitwarden.com:8080/password/sites?and&query#hash"),
      ).toBe("bitwarden.com");
      expect(
        Utils.getHostname("https://user:password@bitwarden.com:8080/password/sites?and&query#hash"),
      ).toBe("bitwarden.com");
      expect(Utils.getHostname("https://bitwarden.unknown")).toBe("bitwarden.unknown");
    });

    it("should handle valid urls with an underscore in subdomain", () => {
      expect(Utils.getHostname("my_vault.bitwarden.com/")).toBe("my_vault.bitwarden.com");
      expect(Utils.getHostname("http://my_vault.bitwarden.com/")).toBe("my_vault.bitwarden.com");
      expect(Utils.getHostname("https://my_vault.bitwarden.com/")).toBe("my_vault.bitwarden.com");
    });

    it("should support urls containing umlauts", () => {
      expect(Utils.getHostname("bütwarden.com")).toBe("bütwarden.com");
      expect(Utils.getHostname("http://bütwarden.com")).toBe("bütwarden.com");
      expect(Utils.getHostname("https://bütwarden.com")).toBe("bütwarden.com");

      expect(Utils.getHostname("subdomain.bütwarden.com")).toBe("subdomain.bütwarden.com");
      expect(Utils.getHostname("http://subdomain.bütwarden.com")).toBe("subdomain.bütwarden.com");
      expect(Utils.getHostname("https://subdomain.bütwarden.com")).toBe("subdomain.bütwarden.com");
    });

    // Test examples here gathered from https://www.iana.org/domains/reserved
    it("should support urls containing unicode characters", () => {
      // Arabic Arabic
      expect(Utils.getHostname("https://www.إختبار.com")).toBe("www.إختبار.com");

      // Persian Arabic
      expect(Utils.getHostname("https://www.آزمایشی.com")).toBe("www.آزمایشی.com");

      // Chinese Han (Simplified variant)
      expect(Utils.getHostname("https://www.测试.com")).toBe("www.测试.com");

      // Chinese Han (Traditional variant)
      expect(Utils.getHostname("https://www.測試.com")).toBe("www.測試.com");

      // Russian Cyrillic
      expect(Utils.getHostname("https://www.испытание.com")).toBe("www.испытание.com");

      // Hindi Devanagari (Nagari)
      expect(Utils.getHostname("https://www.परीक्षा.com")).toBe("www.परीक्षा.com");

      // Greek, Modern (1453-) Greek
      expect(Utils.getHostname("https://www.δοκιμή.com")).toBe("www.δοκιμή.com");

      // Korean Hangul (Hangŭl, Hangeul)
      expect(Utils.getHostname("https://www.테스트.com")).toBe("www.테스트.com");

      // Yiddish Hebrew
      expect(Utils.getHostname("https://www.טעסט.com")).toBe("www.טעסט.com");

      // Japanese Katakana
      expect(Utils.getHostname("https://www.テスト.com")).toBe("www.テスト.com");

      // Tamil Tamil
      expect(Utils.getHostname("https://www.பரிட்சை.com")).toBe("www.பரிட்சை.com");
    });

    it("should support punycode urls", () => {
      expect(Utils.getHostname("xn--btwarden-65a.com")).toBe("xn--btwarden-65a.com");
      expect(Utils.getHostname("xn--btwarden-65a.com")).toBe("xn--btwarden-65a.com");
      expect(Utils.getHostname("xn--btwarden-65a.com")).toBe("xn--btwarden-65a.com");

      expect(Utils.getHostname("subdomain.xn--btwarden-65a.com")).toBe(
        "subdomain.xn--btwarden-65a.com",
      );
      expect(Utils.getHostname("http://subdomain.xn--btwarden-65a.com")).toBe(
        "subdomain.xn--btwarden-65a.com",
      );
      expect(Utils.getHostname("https://subdomain.xn--btwarden-65a.com")).toBe(
        "subdomain.xn--btwarden-65a.com",
      );
    });

    it("should support localhost", () => {
      expect(Utils.getHostname("localhost")).toBe("localhost");
      expect(Utils.getHostname("http://localhost")).toBe("localhost");
      expect(Utils.getHostname("https://localhost")).toBe("localhost");
    });

    it("should support localhost with subdomain", () => {
      expect(Utils.getHostname("subdomain.localhost")).toBe("subdomain.localhost");
      expect(Utils.getHostname("http://subdomain.localhost")).toBe("subdomain.localhost");
      expect(Utils.getHostname("https://subdomain.localhost")).toBe("subdomain.localhost");
    });

    it("should support IPv4", () => {
      expect(Utils.getHostname("192.168.1.1")).toBe("192.168.1.1");
      expect(Utils.getHostname("http://192.168.1.1")).toBe("192.168.1.1");
      expect(Utils.getHostname("https://192.168.1.1")).toBe("192.168.1.1");
    });

    it("should support IPv6", () => {
      expect(Utils.getHostname("[2620:fe::fe]")).toBe("2620:fe::fe");
      expect(Utils.getHostname("http://[2620:fe::fe]")).toBe("2620:fe::fe");
      expect(Utils.getHostname("https://[2620:fe::fe]")).toBe("2620:fe::fe");
    });
  });

  describe("newGuid", () => {
    it("should create a valid guid", () => {
      const validGuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      expect(Utils.newGuid()).toMatch(validGuid);
    });
  });

  describe("fromByteStringToArray", () => {
    it("should handle null", () => {
      expect(Utils.fromByteStringToArray(null)).toEqual(null);
    });
  });

  function runInBothEnvironments(testName: string, testFunc: () => void): void {
    const environments = [
      { isNode: true, name: "Node environment" },
      { isNode: false, name: "non-Node environment" },
    ];

    environments.forEach((env) => {
      it(`${testName} in ${env.name}`, () => {
        Utils.isNode = env.isNode;
        testFunc();
      });
    });
  }

  const asciiHelloWorld = "hello world";
  const asciiHelloWorldArray = [104, 101, 108, 108, 111, 32, 119, 111, 114, 108, 100];
  const b64HelloWorldString = "aGVsbG8gd29ybGQ=";

  describe("fromBufferToB64(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments("should convert an ArrayBuffer to a b64 string", () => {
      const buffer = new Uint8Array(asciiHelloWorldArray).buffer;
      const b64String = Utils.fromBufferToB64(buffer);
      expect(b64String).toBe(b64HelloWorldString);
    });

    runInBothEnvironments("should return empty string for an empty ArrayBuffer", () => {
      const buffer = new Uint8Array([]).buffer;
      const b64String = Utils.fromBufferToB64(buffer);
      expect(b64String).toBe("");
    });

    runInBothEnvironments("should return null for null input", () => {
      const b64String = Utils.fromBufferToB64(null);
      expect(b64String).toBeNull();
    });

    runInBothEnvironments("returns null for undefined input", () => {
      const b64 = Utils.fromBufferToB64(undefined as unknown as ArrayBuffer);
      expect(b64).toBeNull();
    });

    runInBothEnvironments("returns empty string for empty input", () => {
      const b64 = Utils.fromBufferToB64(new ArrayBuffer(0));
      expect(b64).toBe("");
    });

    runInBothEnvironments("accepts Uint8Array directly", () => {
      const u8 = new Uint8Array(asciiHelloWorldArray);
      const b64 = Utils.fromBufferToB64(u8);
      expect(b64).toBe(b64HelloWorldString);
    });

    runInBothEnvironments("respects byteOffset/byteLength (view window)", () => {
      // [xx, 'hello world', yy] — view should only encode the middle slice
      const prefix = [1, 2, 3];
      const suffix = [4, 5];
      const all = new Uint8Array([...prefix, ...asciiHelloWorldArray, ...suffix]);
      const view = new Uint8Array(all.buffer, prefix.length, asciiHelloWorldArray.length);
      const b64 = Utils.fromBufferToB64(view);
      expect(b64).toBe(b64HelloWorldString);
    });

    runInBothEnvironments("handles DataView (ArrayBufferView other than Uint8Array)", () => {
      const u8 = new Uint8Array(asciiHelloWorldArray);
      const dv = new DataView(u8.buffer, 0, u8.byteLength);
      const b64 = Utils.fromBufferToB64(dv);
      expect(b64).toBe(b64HelloWorldString);
    });

    runInBothEnvironments("handles DataView with offset/length window", () => {
      // Buffer: [xx, 'hello world', yy]
      const prefix = [9, 9, 9];
      const suffix = [8, 8];
      const all = new Uint8Array([...prefix, ...asciiHelloWorldArray, ...suffix]);

      // DataView over just the "hello world" window
      const dv = new DataView(all.buffer, prefix.length, asciiHelloWorldArray.length);

      const b64 = Utils.fromBufferToB64(dv);
      expect(b64).toBe(b64HelloWorldString);
    });

    runInBothEnvironments(
      "encodes empty view (offset-length window of zero) as empty string",
      () => {
        const backing = new Uint8Array([1, 2, 3, 4]);
        const emptyView = new Uint8Array(backing.buffer, 2, 0);
        const b64 = Utils.fromBufferToB64(emptyView);
        expect(b64).toBe("");
      },
    );

    runInBothEnvironments("does not mutate the input", () => {
      const original = new Uint8Array(asciiHelloWorldArray);
      const copyBefore = new Uint8Array(original); // snapshot
      Utils.fromBufferToB64(original);
      expect(original).toEqual(copyBefore); // unchanged
    });

    it("produces the same Base64 in Node vs non-Node mode", () => {
      const bytes = new Uint8Array(asciiHelloWorldArray);

      Utils.isNode = true;
      const nodeB64 = Utils.fromBufferToB64(bytes);

      Utils.isNode = false;
      const browserB64 = Utils.fromBufferToB64(bytes);

      expect(browserB64).toBe(nodeB64);
    });
  });

  describe("fromB64ToArray(...)", () => {
    runInBothEnvironments("should convert a b64 string to an Uint8Array", () => {
      const expectedArray = new Uint8Array(asciiHelloWorldArray);

      const resultArray = Utils.fromB64ToArray(b64HelloWorldString);

      expect(resultArray).toEqual(expectedArray);
    });

    runInBothEnvironments("should return null for null input", () => {
      const expectedArray = Utils.fromB64ToArray(null);
      expect(expectedArray).toBeNull();
    });

    // Hmmm... this passes in browser but not in node
    // as node doesn't throw an error for invalid base64 strings.
    // It instead produces a buffer with the bytes that could be decoded
    // and ignores the rest after an invalid character.
    // https://github.com/nodejs/node/issues/8569
    // This could be mitigated with a regex check before decoding...
    // runInBothEnvironments("should throw an error for invalid base64 string", () => {
    //   const invalidB64String = "invalid base64";
    //   expect(() => {
    //     Utils.fromB64ToArrayBuffer(invalidB64String);
    //   }).toThrow();
    // });
  });

  describe("fromArrayToHex(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments("should convert a Uint8Array to a hex string", () => {
      const arr = new Uint8Array([0x00, 0x01, 0x02, 0x0a, 0xff]);
      const hexString = Utils.fromArrayToHex(arr);
      expect(hexString).toBe("0001020aff");
    });

    runInBothEnvironments("should return null for null input", () => {
      const hexString = Utils.fromArrayToHex(null);
      expect(hexString).toBeNull();
    });

    runInBothEnvironments("should return empty string for an empty Uint8Array", () => {
      const arr = new Uint8Array([]);
      const hexString = Utils.fromArrayToHex(arr);
      expect(hexString).toBe("");
    });
  });

  describe("fromArrayToB64(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments("should convert a Uint8Array to a b64 string", () => {
      const arr = new Uint8Array(asciiHelloWorldArray);
      const b64String = Utils.fromArrayToB64(arr);
      expect(b64String).toBe(b64HelloWorldString);
    });

    runInBothEnvironments("should return null for null input", () => {
      const b64String = Utils.fromArrayToB64(null);
      expect(b64String).toBeNull();
    });

    runInBothEnvironments("should return empty string for an empty Uint8Array", () => {
      const arr = new Uint8Array([]);
      const b64String = Utils.fromArrayToB64(arr);
      expect(b64String).toBe("");
    });
  });

  describe("fromArrayToUrlB64(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments("should convert a Uint8Array to a URL-safe b64 string", () => {
      // Input that produces +, /, and = in standard base64
      const arr = new Uint8Array([251, 255, 254]);
      const urlB64String = Utils.fromArrayToUrlB64(arr);
      // Standard b64 would be "+//+" with padding, URL-safe removes padding and replaces chars
      expect(urlB64String).not.toContain("+");
      expect(urlB64String).not.toContain("/");
      expect(urlB64String).not.toContain("=");
    });

    runInBothEnvironments("should return null for null input", () => {
      const urlB64String = Utils.fromArrayToUrlB64(null);
      expect(urlB64String).toBeNull();
    });

    runInBothEnvironments("should return empty string for an empty Uint8Array", () => {
      const arr = new Uint8Array([]);
      const urlB64String = Utils.fromArrayToUrlB64(arr);
      expect(urlB64String).toBe("");
    });
  });

  describe("fromBufferToUrlB64(...) - SSO PKCE scenario", () => {
    // Simulates a SHA-256 digest that produces padding in standard base64.
    // The PKCE code_challenge (RFC 7636 4.2) MUST be unpadded URL-safe base64.
    const sha256DigestBytes = new Uint8Array([
      0xbb, 0xff, 0xbb, 0xf1, 0xfe, 0xef, 0x9b, 0xf1, 0xbe, 0xef, 0x9b, 0xf1, 0xbe, 0xef, 0x9b,
      0xf1, 0xbe, 0xef, 0xdb, 0xf1, 0xba, 0xef, 0x9b, 0xf1, 0xfe, 0xef, 0x9b, 0xf1, 0xfe, 0xef,
      0x9b, 0xf1,
    ]);

    const TEST_VECTOR_URL_BASE64 = "u_-78f7vm_G-75vxvu-b8b7v2_G675vx_u-b8f7vm_E";
    it("should output the correct value for the test value", () => {
      const result = Utils.fromBufferToUrlB64(sha256DigestBytes.buffer);
      expect(result).toBe(TEST_VECTOR_URL_BASE64);
    });
  });

  describe("fromArrayToUrlB64(...) - SSO PKCE scenario", () => {
    const sha256DigestBytes = new Uint8Array([
      0xbb, 0xff, 0xbb, 0xf1, 0xfe, 0xef, 0x9b, 0xf1, 0xbe, 0xef, 0x9b, 0xf1, 0xbe, 0xef, 0x9b,
      0xf1, 0xbe, 0xef, 0xdb, 0xf1, 0xba, 0xef, 0x9b, 0xf1, 0xfe, 0xef, 0x9b, 0xf1, 0xfe, 0xef,
      0x9b, 0xf1,
    ]);

    const TEST_VECTOR_URL_BASE64 = "u_-78f7vm_G-75vxvu-b8b7v2_G675vx_u-b8f7vm_E";
    it("should output the correct value for the test value", () => {
      const result = Utils.fromArrayToUrlB64(sha256DigestBytes);
      expect(result).toBe(TEST_VECTOR_URL_BASE64);
    });
  });

  describe("fromBufferToUrlB64 and fromArrayToUrlB64 parity", () => {
    const testCases = [
      {
        name: "SHA-256 digest (produces padding)",
        bytes: new Uint8Array([
          0xbb, 0xff, 0xbb, 0xf1, 0xfe, 0xef, 0x9b, 0xf1, 0xbe, 0xef, 0x9b, 0xf1, 0xbe, 0xef, 0x9b,
          0xf1, 0xbe, 0xef, 0xdb, 0xf1, 0xba, 0xef, 0x9b, 0xf1, 0xfe, 0xef, 0x9b, 0xf1, 0xfe, 0xef,
          0x9b, 0xf1,
        ]),
      },
      {
        name: "3 bytes (produces + and / in standard base64)",
        bytes: new Uint8Array([251, 255, 254]),
      },
      { name: "empty input", bytes: new Uint8Array([]) },
      { name: "single byte", bytes: new Uint8Array([0xff]) },
      { name: "two bytes (produces 1 padding char)", bytes: new Uint8Array([0xab, 0xcd]) },
    ];

    testCases.forEach(({ name, bytes }) => {
      it(`should produce identical output for: ${name}`, () => {
        const fromBuffer = Utils.fromBufferToUrlB64(bytes.buffer);
        const fromArray = Utils.fromArrayToUrlB64(bytes);
        expect(fromArray).toBe(fromBuffer);
      });
    });
  });

  describe("fromArrayToByteString(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments("should convert a Uint8Array to a byte string", () => {
      const arr = new Uint8Array(asciiHelloWorldArray);
      const byteString = Utils.fromArrayToByteString(arr);
      expect(byteString).toBe(asciiHelloWorld);
    });

    runInBothEnvironments("should return null for null input", () => {
      const byteString = Utils.fromArrayToByteString(null);
      expect(byteString).toBeNull();
    });

    runInBothEnvironments("should return empty string for an empty Uint8Array", () => {
      const arr = new Uint8Array([]);
      const byteString = Utils.fromArrayToByteString(arr);
      expect(byteString).toBe("");
    });
  });

  describe("fromArrayToUtf8(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments("should convert a Uint8Array to a UTF-8 string", () => {
      const arr = new Uint8Array(asciiHelloWorldArray);
      const utf8String = Utils.fromArrayToUtf8(arr);
      expect(utf8String).toBe(asciiHelloWorld);
    });

    runInBothEnvironments("should return null for null input", () => {
      const utf8String = Utils.fromArrayToUtf8(null);
      expect(utf8String).toBeNull();
    });

    runInBothEnvironments("should return empty string for an empty Uint8Array", () => {
      const arr = new Uint8Array([]);
      const utf8String = Utils.fromArrayToUtf8(arr);
      expect(utf8String).toBe("");
    });

    runInBothEnvironments("should handle multi-byte UTF-8 characters", () => {
      // "日本" in UTF-8 bytes
      const arr = new Uint8Array([0xe6, 0x97, 0xa5, 0xe6, 0x9c, 0xac]);
      const utf8String = Utils.fromArrayToUtf8(arr);
      expect(utf8String).toBe("日本");
    });
  });

  describe("Base64 and ArrayBuffer round trip conversions", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments(
      "should correctly round trip convert from ArrayBuffer to base64 and back",
      () => {
        // Start with a known ArrayBuffer
        const originalArray = new Uint8Array(asciiHelloWorldArray);
        const originalBuffer = originalArray.buffer;

        // Convert ArrayBuffer to a base64 string
        const b64String = Utils.fromBufferToB64(originalBuffer);

        // Convert that base64 string back to an ArrayBuffer
        const roundTrippedBuffer = Utils.fromB64ToArray(b64String).buffer;
        const roundTrippedArray = new Uint8Array(roundTrippedBuffer);

        // Compare the original ArrayBuffer with the round-tripped ArrayBuffer
        expect(roundTrippedArray).toEqual(originalArray);
      },
    );

    runInBothEnvironments(
      "should correctly round trip convert from base64 to ArrayBuffer and back",
      () => {
        // Convert known base64 string to ArrayBuffer
        const bufferFromB64 = Utils.fromB64ToArray(b64HelloWorldString);

        // Convert the ArrayBuffer back to a base64 string
        const roundTrippedB64String = Utils.fromArrayToB64(bufferFromB64);

        // Compare the original base64 string with the round-tripped base64 string
        expect(roundTrippedB64String).toBe(b64HelloWorldString);
      },
    );
  });

  describe("fromBufferToHex(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    /**
     * Creates a string that represents a sequence of hexadecimal byte values in ascending order.
     * Each byte value corresponds to its position in the sequence.
     *
     * @param {number} length - The number of bytes to include in the string.
     * @return {string} A string of hexadecimal byte values in sequential order.
     *
     * @example
     * // Returns '000102030405060708090a0b0c0d0e0f101112...ff'
     * createSequentialHexByteString(256);
     */
    function createSequentialHexByteString(length: number) {
      let sequentialHexString = "";
      for (let i = 0; i < length; i++) {
        // Convert the number to a hex string and pad with leading zeros if necessary
        const hexByte = i.toString(16).padStart(2, "0");
        sequentialHexString += hexByte;
      }
      return sequentialHexString;
    }

    runInBothEnvironments("should convert an ArrayBuffer to a hex string", () => {
      const buffer = new Uint8Array([0, 1, 10, 16, 255]).buffer;
      const hexString = Utils.fromBufferToHex(buffer);
      expect(hexString).toBe("00010a10ff");
    });

    runInBothEnvironments("should handle an empty buffer", () => {
      const buffer = new ArrayBuffer(0);
      const hexString = Utils.fromBufferToHex(buffer);
      expect(hexString).toBe("");
    });

    runInBothEnvironments(
      "should correctly convert a large buffer containing a repeating sequence of all 256 unique byte values to hex",
      () => {
        const largeBuffer = new Uint8Array(1024).map((_, index) => index % 256).buffer;
        const hexString = Utils.fromBufferToHex(largeBuffer);
        const expectedHexString = createSequentialHexByteString(256).repeat(4);
        expect(hexString).toBe(expectedHexString);
      },
    );

    runInBothEnvironments("should correctly convert a buffer with a single byte to hex", () => {
      const singleByteBuffer = new Uint8Array([0xab]).buffer;
      const hexString = Utils.fromBufferToHex(singleByteBuffer);
      expect(hexString).toBe("ab");
    });

    runInBothEnvironments(
      "should correctly convert a buffer with an odd number of bytes to hex",
      () => {
        const oddByteBuffer = new Uint8Array([0x01, 0x23, 0x45, 0x67, 0x89]).buffer;
        const hexString = Utils.fromBufferToHex(oddByteBuffer);
        expect(hexString).toBe("0123456789");
      },
    );
  });

  describe("hexStringToArrayBuffer(...)", () => {
    test("should convert a hex string to an ArrayBuffer correctly", () => {
      const hexString = "ff0a1b"; // Arbitrary hex string
      const expectedResult = new Uint8Array([255, 10, 27]).buffer;
      const result = Utils.hexStringToArrayBuffer(hexString);
      expect(new Uint8Array(result)).toEqual(new Uint8Array(expectedResult));
    });

    test("should throw an error if the hex string length is not even", () => {
      const hexString = "abc"; // Odd number of characters
      expect(() => {
        Utils.hexStringToArrayBuffer(hexString);
      }).toThrow("HexString has to be an even length");
    });

    test("should convert a hex string representing zero to an ArrayBuffer correctly", () => {
      const hexString = "00";
      const expectedResult = new Uint8Array([0]).buffer;
      const result = Utils.hexStringToArrayBuffer(hexString);
      expect(new Uint8Array(result)).toEqual(new Uint8Array(expectedResult));
    });

    test("should handle an empty hex string", () => {
      const hexString = "";
      const expectedResult = new ArrayBuffer(0);
      const result = Utils.hexStringToArrayBuffer(hexString);
      expect(result).toEqual(expectedResult);
    });

    test("should convert a long hex string to an ArrayBuffer correctly", () => {
      const hexString = "0102030405060708090a0b0c0d0e0f";
      const expectedResult = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
        .buffer;
      const result = Utils.hexStringToArrayBuffer(hexString);
      expect(new Uint8Array(result)).toEqual(new Uint8Array(expectedResult));
    });
  });

  describe("ArrayBuffer and Hex string round trip conversions", () => {
    runInBothEnvironments(
      "should allow round-trip conversion from ArrayBuffer to hex and back",
      () => {
        const originalBuffer = new Uint8Array([10, 20, 30, 40, 255]).buffer; // arbitrary buffer
        const hexString = Utils.fromBufferToHex(originalBuffer);
        const roundTripBuffer = Utils.hexStringToArrayBuffer(hexString);
        expect(new Uint8Array(roundTripBuffer)).toEqual(new Uint8Array(originalBuffer));
      },
    );

    runInBothEnvironments(
      "should allow round-trip conversion from hex to ArrayBuffer and back",
      () => {
        const hexString = "0a141e28ff"; // arbitrary hex string
        const bufferFromHex = Utils.hexStringToArrayBuffer(hexString);
        const roundTripHexString = Utils.fromBufferToHex(bufferFromHex);
        expect(roundTripHexString).toBe(hexString);
      },
    );
  });

  describe("mapToRecord", () => {
    it("should handle null", () => {
      expect(Utils.mapToRecord(null)).toEqual(null);
    });

    it("should handle empty map", () => {
      expect(Utils.mapToRecord(new Map())).toEqual({});
    });

    it("should handle convert a Map to a Record", () => {
      const map = new Map([
        ["key1", "value1"],
        ["key2", "value2"],
      ]);
      expect(Utils.mapToRecord(map)).toEqual({ key1: "value1", key2: "value2" });
    });

    it("should handle convert a Map to a Record with non-string keys", () => {
      const map = new Map([
        [1, "value1"],
        [2, "value2"],
      ]);
      const result = Utils.mapToRecord(map);
      expect(result).toEqual({ 1: "value1", 2: "value2" });
      expect(Utils.recordToMap(result)).toEqual(map);
    });

    it("should not convert an object if it's not a map", () => {
      const obj = { key1: "value1", key2: "value2" };
      expect(Utils.mapToRecord(obj as any)).toEqual(obj);
    });
  });

  describe("recordToMap", () => {
    it("should handle null", () => {
      expect(Utils.recordToMap(null)).toEqual(null);
    });

    it("should handle empty record", () => {
      expect(Utils.recordToMap({})).toEqual(new Map());
    });

    it("should handle convert a Record to a Map", () => {
      const record = { key1: "value1", key2: "value2" };
      expect(Utils.recordToMap(record)).toEqual(new Map(Object.entries(record)));
    });

    it("should handle convert a Record to a Map with non-string keys", () => {
      const record = { 1: "value1", 2: "value2" };
      const result = Utils.recordToMap(record);
      expect(result).toEqual(
        new Map([
          [1, "value1"],
          [2, "value2"],
        ]),
      );
      expect(Utils.mapToRecord(result)).toEqual(record);
    });

    it("should not convert an object if already a map", () => {
      const map = new Map([
        ["key1", "value1"],
        ["key2", "value2"],
      ]);
      expect(Utils.recordToMap(map as any)).toEqual(map);
    });
  });

  describe("encodeRFC3986URIComponent", () => {
    it("returns input string with expected encoded chars", () => {
      expect(Utils.encodeRFC3986URIComponent("test'user@example.com")).toBe(
        "test%27user%40example.com",
      );
      expect(Utils.encodeRFC3986URIComponent("(test)user@example.com")).toBe(
        "%28test%29user%40example.com",
      );
      expect(Utils.encodeRFC3986URIComponent("testuser!@example.com")).toBe(
        "testuser%21%40example.com",
      );
      expect(Utils.encodeRFC3986URIComponent("Test*User@example.com")).toBe(
        "Test%2AUser%40example.com",
      );
    });
  });

  describe("normalizePath", () => {
    it("removes a single traversal", () => {
      expect(Utils.normalizePath("../test")).toBe("test");
    });

    it("removes deep traversals", () => {
      expect(Utils.normalizePath("../../test")).toBe("test");
    });

    it("removes intermediate traversals", () => {
      expect(Utils.normalizePath("test/../test")).toBe("test");
    });

    it("removes multiple encoded traversals", () => {
      expect(
        Utils.normalizePath("api/sends/access/..%2f..%2f..%2fapi%2fsends%2faccess%2fsendkey"),
      ).toBe(path.normalize("api/sends/access/sendkey"));
    });
  });

  describe("containsTraversalIndicators", () => {
    describe("detects common path traversal patterns", () => {
      it.each([
        ["double-dot segment", "https://example.com/api/../secret"],
        ["double-dot at root", "https://example.com/../etc/passwd"],
        ["double-dot only in path", "../secret"],
        ["double-encoded single dot", "https://example.com/api/%252e/secret"],
        ["percent-encoded double dot (%2e%2e)", "https://example.com/api/%2e%2e/secret"],
        ["backslash segment", "https://example.com/api/..\\secret"],
        ["backslash only in path", "..\\secret"],
        ["percent-encoded backslash (%5c)", "https://example.com/api/%5c..%5c"],
      ])("returns true for %s", (_label: string, url: string) => {
        expect(Utils.containsTraversalIndicators(url)).toBe(true);
      });
    });

    describe("detects control characters used to evade pattern matching", () => {
      it.each([
        // TAB (\t / %09)
        // Single-encoded %09 decodes to \t, which is in pathTraversalPatterns.
        ["TAB character in path (decoded from %09)", "https://example.com/api/.%09./secret"],
        // Literal \t in the input string — matched directly against pathTraversalPatterns.
        ["literal TAB between dots", "https://example.com/api/.\t./secret"],
        // Double-encoded %2509: decodeURIComponent resolves %25 → '%', yielding literal
        // '%09' in the decoded string. The '%09' entry in pathTraversalPatterns matches it.
        ["double-encoded TAB (%2509)", "https://example.com/api/.%2509./secret"],

        // LF (\n / %0a)
        // Single-encoded %0a decodes to \n, matched by the '\n' entry.
        ["LF character in path (decoded from %0a)", "https://example.com/api/.%0a./secret"],
        // Double-encoded %250a: decodes once to '%0a' literal string, matched by '%0a' entry.
        ["double-encoded LF (%250a)", "https://example.com/api/.%250a./secret"],

        // CR (\r / %0d)
        // Single-encoded %0d decodes to \r, matched by the '\r' entry.
        ["CR character in path (decoded from %0d)", "https://example.com/api/.%0d./secret"],
        // Double-encoded %250d: decodes once to '%0d' literal string, matched by '%0d' entry.
        ["double-encoded CR (%250d)", "https://example.com/api/.%250d./secret"],

        // Null byte (\0 / %00)
        // Single-encoded %00 decodes to \0, matched by the '\0' entry.
        ["null byte in path (decoded from %00)", "https://example.com/api/%00secret"],
        // Double-encoded %2500: decodes once to '%00' literal string, matched by '%00' entry.
        ["double-encoded null (%2500)", "https://example.com/api/%2500secret"],
      ])("returns true for %s", (_label: string, url: string) => {
        expect(Utils.containsTraversalIndicators(url)).toBe(true);
      });
    });

    describe("detects dangerous characters in query parameters", () => {
      it.each([
        ["literal slash in query value", "https://example.com/api?next=/admin"],
        ["percent-encoded slash in query value", "https://example.com/api?next=%2fadmin"],
        ["literal hash in query value", "https://example.com/api?ref=foo#bar"],
        ["percent-encoded hash in query value", "https://example.com/api?ref=foo%23bar"],
        [
          "double-dot in query param value (decoded by full-URL decode pass)",
          "https://example.com/api?path=../secret",
        ],
      ])("returns true for %s", (_label: string, url: string) => {
        expect(Utils.containsTraversalIndicators(url)).toBe(true);
      });
    });

    describe("returns false for safe URLs", () => {
      it.each([
        ["simple API path", "https://example.com/api/ciphers"],
        [
          "path with a GUID segment",
          "https://example.com/api/ciphers/3bfbde77-4e49-4a6b-bc24-b18800e20c50",
        ],
        ["path with a safe query parameter", "https://example.com/api/ciphers?includeShared=true"],
        ["root path only", "https://example.com/"],
        ["API base with no path", "https://example.com"],
      ])("returns false for %s", (_label: string, url: string) => {
        expect(Utils.containsTraversalIndicators(url)).toBe(false);
      });
    });

    describe("known limitations", () => {
      it("returns false for a parameter-substitution URL with no traversal characters", () => {
        // A caller-controlled segment that is a non-GUID string but contains no
        // pattern-list characters is not caught here. This is expected: the primary
        // defense is isId() validation at the input boundary. This heuristic is
        // supplementary and cannot replace structural validation.
        expect(
          Utils.containsTraversalIndicators("https://example.com/api/ciphers/arbitrary-id"),
        ).toBe(false);
      });

      it("returns false for fullwidth Unicode dots (U+FF0E)", () => {
        // Fullwidth full stop (U+FF0E) looks like a dot visually but is not in the
        // pattern list (".." checks ASCII 0x2E only). decodeURIComponent does not
        // normalize Unicode lookalikes. Detection of such characters is outside
        // this function's scope.
        const fullwidthDot = "\uFF0E\uFF0E";
        expect(
          Utils.containsTraversalIndicators(`https://example.com/api/${fullwidthDot}/secret`),
        ).toBe(false);
      });

      it("returns false for valid percent-encoding that decodes to characters outside the pattern list", () => {
        // The pattern list is finite. Valid UTF-8 percent-encoded sequences that
        // decode to characters not in the checked set are not detected. For example,
        // %c2%a0 decodes to U+00A0 (non-breaking space) — syntactically valid,
        // not in any pattern list entry, and not flagged. By definition a denylist
        // cannot enumerate every possible input. Structural input validation at the boundary
        // is the primary defense for unknown encodings.
        expect(
          Utils.containsTraversalIndicators("https://example.com/api/%c2%a0segment/secret"),
        ).toBe(false);
      });

      it("returns false when a dangerous character appears after a second ? in the query string", () => {
        // split("?")[1] captures only the segment between the first and second '?'.
        // Content after the second '?' (index [2]) is not inspected. A slash in that
        // position is not detected. This is a known structural limitation of using
        // split("?")[1] rather than joining all query segments.
        expect(Utils.containsTraversalIndicators("https://example.com/api?a=1?b=/x")).toBe(false);
      });
    });

    describe("handles malformed URI input", () => {
      it("returns true for a percent sequence that is not valid UTF-8 (overlong encoding)", () => {
        // %c0%ae is an overlong UTF-8 encoding of '.'. decodeURIComponent throws a
        // URIError for invalid byte sequences. The function treats a decode failure
        // as suspicious and returns true (conservative fail-closed behavior).
        expect(
          Utils.containsTraversalIndicators("https://example.com/api/%c0%ae%c0%ae/secret"),
        ).toBe(true);
      });
    });

    describe("case insensitive matching", () => {
      it.each([
        ["uppercase %2E%2E", "https://example.com/api/%2E%2E/secret"],
        ["uppercase %5C", "https://example.com/api/%5C"],
        ["uppercase %2F in query", "https://example.com/api?next=%2Fadmin"],
        ["mixed case %2e%2E", "https://example.com/api/%2e%2E/secret"],
      ])("returns true for %s", (_label: string, url: string) => {
        expect(Utils.containsTraversalIndicators(url)).toBe(true);
      });
    });

    describe("edge cases", () => {
      it("returns false for an empty string", () => {
        expect(Utils.containsTraversalIndicators("")).toBe(false);
      });

      it("returns false for a URL with a trailing ? and no query value", () => {
        // containsDangerousQueryPatterns returns false when the query string
        // segment after split("?")[1] is empty or falsy.
        expect(Utils.containsTraversalIndicators("https://example.com/api?")).toBe(false);
      });

      it("returns true for a path-only URL with no host", () => {
        expect(Utils.containsTraversalIndicators("../secret")).toBe(true);
      });

      it("returns true for a string that is only a traversal indicator", () => {
        expect(Utils.containsTraversalIndicators("..")).toBe(true);
      });
    });
  });

  describe("getUrl", () => {
    it("assumes a http protocol if no protocol is specified", () => {
      const urlString = "www.exampleapp.com.au:4000";

      const actual = Utils.getUrl(urlString);

      expect(actual.protocol).toBe("http:");
    });
  });

  describe("daysRemaining", () => {
    beforeAll(() => {
      const now = new Date(2023, 9, 2, 10);
      jest.spyOn(Date, "now").mockReturnValue(now.getTime());
    });

    afterAll(() => {
      jest.restoreAllMocks();
    });

    it("should return 0 for equal dates", () => {
      expect(Utils.daysRemaining(new Date(2023, 9, 2))).toBe(0);
      expect(Utils.daysRemaining(new Date(2023, 9, 2, 12))).toBe(0);
    });

    it("should return 0 for dates in the past", () => {
      expect(Utils.daysRemaining(new Date(2020, 5, 11))).toBe(0);
      expect(Utils.daysRemaining(new Date(2023, 9, 1))).toBe(0);
    });

    it("should handle future dates", () => {
      expect(Utils.daysRemaining(new Date(2023, 9, 3, 10))).toBe(1);
      expect(Utils.daysRemaining(new Date(2023, 10, 12, 10))).toBe(41);
      // leap year
      expect(Utils.daysRemaining(new Date(2024, 9, 2, 10))).toBe(366);
    });
  });

  describe("fromBufferToUtf8(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments("should convert an ArrayBuffer to a utf8 string", () => {
      const buffer = new Uint8Array(asciiHelloWorldArray).buffer;
      const str = Utils.fromBufferToUtf8(buffer);
      expect(str).toBe(asciiHelloWorld);
    });

    runInBothEnvironments("should handle an empty buffer", () => {
      const buffer = new ArrayBuffer(0);
      const str = Utils.fromBufferToUtf8(buffer);
      expect(str).toBe("");
    });

    runInBothEnvironments("should convert a binary ArrayBuffer to a binary string", () => {
      const cases = [
        {
          input: [
            174, 21, 17, 79, 39, 130, 132, 173, 49, 180, 113, 118, 160, 15, 47, 99, 57, 208, 141,
            187, 54, 194, 153, 12, 37, 130, 155, 213, 125, 196, 241, 101,
          ],
          output: "�O'���1�qv�/c9Ѝ�6%���}��e",
        },
        {
          input: [
            88, 17, 69, 41, 75, 69, 128, 225, 252, 219, 146, 72, 162, 14, 139, 120, 30, 239, 105,
            229, 14, 131, 174, 119, 61, 88, 108, 135, 60, 88, 120, 145,
          ],
          output: "XE)KE���ےH��x�i���w=Xl�<Xx�",
        },
        {
          input: [
            121, 110, 81, 148, 48, 67, 209, 43, 3, 39, 143, 184, 237, 184, 213, 183, 84, 157, 47, 6,
            31, 183, 99, 142, 155, 156, 192, 107, 118, 64, 176, 36,
          ],
          output: "ynQ�0C�+'����շT�/�c����kv@�$",
        },
      ];

      cases.forEach((c) => {
        const buffer = new Uint8Array(c.input).buffer;
        const str = Utils.fromBufferToUtf8(buffer);
        // Match the expected output
        expect(str).toBe(c.output);
        // Make sure it matches with the Node.js Buffer output
        expect(str).toBe(Buffer.from(buffer).toString("utf8"));
      });
    });
  });

  describe("fromUtf8ToB64(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments("should handle empty string", () => {
      const str = Utils.fromUtf8ToB64("");
      expect(str).toBe("");
    });

    runInBothEnvironments("should convert a normal b64 string", () => {
      const str = Utils.fromUtf8ToB64(asciiHelloWorld);
      expect(str).toBe(b64HelloWorldString);
    });

    runInBothEnvironments("should convert various special characters", () => {
      const cases = [
        { input: "»", output: "wrs=" },
        { input: "¦", output: "wqY=" },
        { input: "£", output: "wqM=" },
        { input: "é", output: "w6k=" },
        { input: "ö", output: "w7Y=" },
        { input: "»»", output: "wrvCuw==" },
      ];
      cases.forEach((c) => {
        const utfStr = c.input;
        const str = Utils.fromUtf8ToB64(utfStr);
        expect(str).toBe(c.output);
      });
    });
  });

  describe("fromB64ToUtf8(...)", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    runInBothEnvironments("should handle empty string", () => {
      const str = Utils.fromB64ToUtf8("");
      expect(str).toBe("");
    });

    runInBothEnvironments("should convert a normal b64 string", () => {
      const str = Utils.fromB64ToUtf8(b64HelloWorldString);
      expect(str).toBe(asciiHelloWorld);
    });

    runInBothEnvironments("should handle various special characters", () => {
      const cases = [
        { input: "wrs=", output: "»" },
        { input: "wqY=", output: "¦" },
        { input: "wqM=", output: "£" },
        { input: "w6k=", output: "é" },
        { input: "w7Y=", output: "ö" },
        { input: "wrvCuw==", output: "»»" },
      ];

      cases.forEach((c) => {
        const b64Str = c.input;
        const str = Utils.fromB64ToUtf8(b64Str);
        expect(str).toBe(c.output);
      });
    });
  });

  // Characterization tests: pin the current output of the four UTF-8 / base64 helpers for the
  // edge-case inputs from the PM-36873 buffer parity test. Empty-input cases are omitted because
  // the per-method describes above already cover them.
  describe("characterization: fromArrayToUtf8", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    const cases: { name: string; bytes: number[]; expected: string }[] = [
      {
        name: "ascii 'Hello, World!'",
        bytes: [0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x2c, 0x20, 0x57, 0x6f, 0x72, 0x6c, 0x64, 0x21],
        expected: "Hello, World!",
      },
      {
        name: "multibyte 'h\u00e9llo w\u00f6rld \u65e5\u672c\u8a9e \ud83c\udf89'",
        bytes: [
          0x68, 0xc3, 0xa9, 0x6c, 0x6c, 0x6f, 0x20, 0x77, 0xc3, 0xb6, 0x72, 0x6c, 0x64, 0x20, 0xe6,
          0x97, 0xa5, 0xe6, 0x9c, 0xac, 0xe8, 0xaa, 0x9e, 0x20, 0xf0, 0x9f, 0x8e, 0x89,
        ],
        expected: "h\u00e9llo w\u00f6rld \u65e5\u672c\u8a9e \ud83c\udf89",
      },
      { name: "lone 0xFF", bytes: [0xff], expected: "\ufffd" },
      { name: "truncated multibyte e2 82", bytes: [0xe2, 0x82], expected: "\ufffd" },
      { name: "overlong c0 80", bytes: [0xc0, 0x80], expected: "\ufffd\ufffd" },
      {
        name: "encoded surrogate ed a0 80",
        bytes: [0xed, 0xa0, 0x80],
        expected: "\ufffd\ufffd\ufffd",
      },
    ];

    cases.forEach(({ name, bytes, expected }) => {
      runInBothEnvironments(`decodes ${name}`, () => {
        expect(Utils.fromArrayToUtf8(new Uint8Array(bytes))).toBe(expected);
      });
    });
  });

  describe("characterization: fromBufferToUtf8", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    const cases: { name: string; bytes: number[]; expected: string }[] = [
      {
        name: "ascii 'Hello, World!'",
        bytes: [0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x2c, 0x20, 0x57, 0x6f, 0x72, 0x6c, 0x64, 0x21],
        expected: "Hello, World!",
      },
      {
        name: "multibyte 'h\u00e9llo w\u00f6rld \u65e5\u672c\u8a9e \ud83c\udf89'",
        bytes: [
          0x68, 0xc3, 0xa9, 0x6c, 0x6c, 0x6f, 0x20, 0x77, 0xc3, 0xb6, 0x72, 0x6c, 0x64, 0x20, 0xe6,
          0x97, 0xa5, 0xe6, 0x9c, 0xac, 0xe8, 0xaa, 0x9e, 0x20, 0xf0, 0x9f, 0x8e, 0x89,
        ],
        expected: "h\u00e9llo w\u00f6rld \u65e5\u672c\u8a9e \ud83c\udf89",
      },
      { name: "lone 0xFF", bytes: [0xff], expected: "\ufffd" },
      { name: "truncated multibyte e2 82", bytes: [0xe2, 0x82], expected: "\ufffd" },
      { name: "overlong c0 80", bytes: [0xc0, 0x80], expected: "\ufffd\ufffd" },
      {
        name: "encoded surrogate ed a0 80",
        bytes: [0xed, 0xa0, 0x80],
        expected: "\ufffd\ufffd\ufffd",
      },
    ];

    cases.forEach(({ name, bytes, expected }) => {
      runInBothEnvironments(`decodes ${name}`, () => {
        expect(Utils.fromBufferToUtf8(new Uint8Array(bytes).buffer)).toBe(expected);
      });
    });
  });

  describe("characterization: fromUtf8ToB64", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    const cases: { name: string; input: string; expected: string }[] = [
      { name: "ascii 'Hello, World!'", input: "Hello, World!", expected: "SGVsbG8sIFdvcmxkIQ==" },
      {
        name: "multibyte 'h\u00e9llo w\u00f6rld \u65e5\u672c\u8a9e \ud83c\udf89'",
        input: "h\u00e9llo w\u00f6rld \u65e5\u672c\u8a9e \ud83c\udf89",
        expected: "aMOpbGxvIHfDtnJsZCDml6XmnKzoqp4g8J+OiQ==",
      },
      { name: "lone high surrogate \\uD800", input: "\uD800", expected: "77+9" },
      { name: "lone low surrogate \\uDC00", input: "\uDC00", expected: "77+9" },
      { name: "embedded lone surrogate a\\uD800b", input: "a\uD800b", expected: "Ye+/vWI=" },
    ];

    cases.forEach(({ name, input, expected }) => {
      runInBothEnvironments(`encodes ${name}`, () => {
        expect(Utils.fromUtf8ToB64(input)).toBe(expected);
      });
    });
  });

  describe("characterization: fromB64ToUtf8", () => {
    const originalIsNode = Utils.isNode;

    afterEach(() => {
      Utils.isNode = originalIsNode;
    });

    const cases: { name: string; input: string; expected: string }[] = [
      { name: "padded 'SGVsbG8='", input: "SGVsbG8=", expected: "Hello" },
      { name: "unpadded 'SGVsbG8'", input: "SGVsbG8", expected: "Hello" },
      {
        name: "embedded whitespace 'SGVs\\n bG8 g\\tV29ybGQh'",
        input: "SGVs\n bG8 g\tV29ybGQh",
        expected: "Hello World!",
      },
    ];

    cases.forEach(({ name, input, expected }) => {
      runInBothEnvironments(`decodes ${name}`, () => {
        expect(Utils.fromB64ToUtf8(input)).toBe(expected);
      });
    });

    const throwingCases: { name: string; input: string }[] = [
      { name: "url-safe alphabet '-_-_7w==' (bytes fb ff bf ef)", input: "-_-_7w==" },
      { name: "invalid characters 'SGVsbG8!@#='", input: "SGVsbG8!@#=" },
      { name: "extra data after padding 'SGVsbG8=SGVsbG8='", input: "SGVsbG8=SGVsbG8=" },
    ];

    throwingCases.forEach(({ name, input }) => {
      runInBothEnvironments(`throws on ${name}`, () => {
        expect(() => Utils.fromB64ToUtf8(input)).toThrow();
      });
    });

    runInBothEnvironments(
      "decodes url-safe input once normalized by fromUrlB64ToUtf8 'aGVsbG8_d29ybGQ'",
      () => {
        // fromUrlB64ToUtf8 maps -/_ to +/ and re-pads before calling fromB64ToUtf8.
        expect(Utils.fromUrlB64ToUtf8("aGVsbG8_d29ybGQ")).toBe("hello?world");
      },
    );
  });

  describe("chunkArray", () => {
    it("handles empty array", () => {
      const result = Utils.chunkArray([], 3);
      expect(result).toEqual([]);
    });

    it("handles null array", () => {
      const result = Utils.chunkArray(null!, 3);
      expect(result).toEqual([]);
    });

    it.each([0, -1, null!])("handles errors on invalid chunk sizes", (chunkSize: number) => {
      expect(() => Utils.chunkArray([1, 2, 3], chunkSize)).toThrow(
        `Chunk size must be greater than 0`,
      );
    });

    it("handles chunk size of 1", () => {
      const result = Utils.chunkArray([1, 2, 3], 1);
      expect(result).toEqual([[1], [2], [3]]);
    });

    it("handles chunk size equal to array length", () => {
      const result = Utils.chunkArray([1, 2, 3], 3);
      expect(result).toEqual([[1, 2, 3]]);
    });

    it("handles chunk size greater than array length", () => {
      const result = Utils.chunkArray([1, 2, 3], 5);
      expect(result).toEqual([[1, 2, 3]]);
    });

    it("handles chunk size less than array length", () => {
      const result = Utils.chunkArray([1, 2, 3, 4, 5], 2);
      expect(result).toEqual([[1, 2], [3, 4], [5]]);
    });
  });
});
