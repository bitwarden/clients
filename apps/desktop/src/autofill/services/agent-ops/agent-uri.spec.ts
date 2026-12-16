import { describeUri } from "./agent-uri";

const labels = { nonAscii: "NONASCII", userinfo: "USERINFO" };

describe("describeUri", () => {
  it("shows a plain address as typed", () => {
    expect(describeUri("https://bank.test", labels)).toBe("https://bank.test");
  });

  it("shows the ASCII host and flags a homograph host", () => {
    const out = describeUri("https://bаnk.test/login", labels);
    expect(out).toContain("(https://xn--");
    expect(out).toContain("NONASCII");
  });

  it("flags a username before the host and shows the real host", () => {
    const out = describeUri("https://bank.com@evil.test", labels);
    expect(out).toContain("(https://evil.test)");
    expect(out).toContain("USERINFO");
  });

  it("keeps a scheme other than http and shows its host", () => {
    expect(describeUri("androidapp://com.example.app", labels)).toBe(
      "androidapp://com.example.app",
    );
  });

  it("shows an address without a scheme as typed", () => {
    expect(describeUri("bank.test/login", labels)).toBe("bank.test/login");
  });

  it("returns text that cannot be parsed as typed", () => {
    expect(describeUri("::", labels)).toBe("::");
  });
});
