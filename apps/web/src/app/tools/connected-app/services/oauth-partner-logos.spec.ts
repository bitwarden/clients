import { getOAuthPartnerLogo } from "./oauth-partner-logos";

describe("getOAuthPartnerLogo", () => {
  it("returns the bundled logo for a registered partner id", () => {
    expect(getOAuthPartnerLogo("partner.grok")).toEqual({
      src: expect.stringContaining("oauth-partners/grok.svg"),
    });
  });

  it.each([["partner.unknown"], [""], [null], [undefined], ["toString"], ["__proto__"]])(
    "returns null for unregistered client id %p",
    (clientId) => {
      expect(getOAuthPartnerLogo(clientId)).toBeNull();
    },
  );

  it("does not match on the partner name, only on the client id", () => {
    const context = { clientId: "partner.impostor", clientName: "Grok" };

    expect(getOAuthPartnerLogo(context.clientId)).toBeNull();
  });
});
