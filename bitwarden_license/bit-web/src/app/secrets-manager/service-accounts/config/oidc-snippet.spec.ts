import { OIDC_TOKEN_EXPIRATION_SECONDS, buildProjectedVolumeSnippet } from "./oidc-snippet";

describe("buildProjectedVolumeSnippet", () => {
  it("includes the audience and a 600 second expiration", () => {
    const yaml = buildProjectedVolumeSnippet("https://identity.example.com");
    expect(OIDC_TOKEN_EXPIRATION_SECONDS).toBe(600);
    expect(yaml).toContain("serviceAccountToken:");
    expect(yaml).toContain('audience: "https://identity.example.com"');
    expect(yaml).toContain("expirationSeconds: 600");
  });

  it("quotes audiences so they remain valid YAML", () => {
    expect(buildProjectedVolumeSnippet("a: b # c")).toContain('audience: "a: b # c"');
  });
});
