import { FormControl } from "@angular/forms";

import {
  isValidIssuerUrl,
  isValidNamespace,
  isValidServiceAccountName,
  issuerUrlValidator,
  namespaceValidator,
  serviceAccountNameValidator,
} from "./trust-policy-validators";

describe("trust policy validators", () => {
  describe("isValidIssuerUrl", () => {
    it.each([
      "https://oidc.example.com",
      "https://oidc.example.com/",
      "https://oidc.example.com:443/path",
      "https://container.googleapis.com/v1/projects/p/locations/l/clusters/c",
      "https://localhost",
    ])("accepts %s", (value) => {
      expect(isValidIssuerUrl(value)).toBe(true);
    });

    it.each([
      ["http scheme", "http://oidc.example.com"],
      ["non-default port", "https://oidc.example.com:8443"],
      ["IPv4 literal", "https://10.0.0.1"],
      ["shorthand IPv4", "https://0x7f.1"],
      ["decimal IPv4", "https://2130706433"],
      ["IPv6 literal", "https://[::1]"],
      ["user info", "https://user:pass@oidc.example.com"],
      ["at sign in path", "https://oidc.example.com/@x"],
      ["query", "https://oidc.example.com?a=b"],
      ["empty query", "https://oidc.example.com?"],
      ["fragment", "https://oidc.example.com#x"],
      ["padded", " https://oidc.example.com"],
      ["relative", "oidc.example.com"],
      ["empty", ""],
      ["too long", "https://oidc.example.com/" + "a".repeat(2000)],
    ])("rejects %s", (_name, value) => {
      expect(isValidIssuerUrl(value)).toBe(false);
    });
  });

  describe("isValidNamespace", () => {
    it.each(["default", "kube-system", "a", "a1", "0abc"])("accepts %s", (v) => {
      expect(isValidNamespace(v)).toBe(true);
    });

    it.each(["", "Prod", "-a", "a-", "a_b", "a.b", "a:b", "a".repeat(64)])("rejects %s", (v) => {
      expect(isValidNamespace(v)).toBe(false);
    });

    it("accepts the 63 character limit", () => {
      expect(isValidNamespace("a".repeat(63))).toBe(true);
    });
  });

  describe("isValidServiceAccountName", () => {
    it.each(["api", "my-app", "my.app", "a.b.c"])("accepts %s", (v) => {
      expect(isValidServiceAccountName(v)).toBe(true);
    });

    it.each([
      "",
      "API",
      "a..b",
      ".a",
      "a.",
      "a_b",
      "a:b",
      "-a.b",
      ("a".repeat(63) + ".").repeat(4),
    ])("rejects %s", (v) => {
      expect(isValidServiceAccountName(v)).toBe(false);
    });

    it("rejects a label over 63 characters", () => {
      expect(isValidServiceAccountName("a".repeat(64))).toBe(false);
    });
  });

  describe("form validators", () => {
    it("leaves empty values to the required validator", () => {
      expect(issuerUrlValidator("m")(new FormControl(""))).toBeNull();
      expect(namespaceValidator("m")(new FormControl(null))).toBeNull();
      expect(serviceAccountNameValidator("m")(new FormControl(""))).toBeNull();
    });

    it("returns null for valid values", () => {
      expect(issuerUrlValidator("m")(new FormControl("https://oidc.example.com"))).toBeNull();
      expect(namespaceValidator("m")(new FormControl("prod"))).toBeNull();
      expect(serviceAccountNameValidator("m")(new FormControl("api"))).toBeNull();
    });

    it("reports a keyed error carrying the message for invalid values", () => {
      expect(issuerUrlValidator("bad url")(new FormControl("http://x.com"))).toEqual({
        issuerUrl: { message: "bad url" },
      });
      expect(namespaceValidator("bad ns")(new FormControl("a:b"))).toEqual({
        namespace: { message: "bad ns" },
      });
      expect(serviceAccountNameValidator("bad sa")(new FormControl("A"))).toEqual({
        serviceAccountName: { message: "bad sa" },
      });
    });
  });
});
