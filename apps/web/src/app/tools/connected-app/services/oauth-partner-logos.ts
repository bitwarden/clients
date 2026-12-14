/** A logo bundled with the web app for a registered "Login with Bitwarden" partner. */
export interface OAuthPartnerLogo {
  /** Path of a bundled image under `images/oauth-partners`. Never a remote URL. */
  src: string;
}

/**
 * Keyed by the server-validated registered partner id (`AuthorizeContext.clientId`). Never key or
 * look up by `clientName` or any other value the authorize request can supply, or another partner
 * could borrow a brand's logo.
 */
const OAUTH_PARTNER_LOGOS: ReadonlyMap<string, OAuthPartnerLogo> = new Map([
  ["partner.grok", { src: "../images/oauth-partners/grok.svg" }],
]);

export function getOAuthPartnerLogo(clientId: string | null | undefined): OAuthPartnerLogo | null {
  return clientId == null ? null : (OAUTH_PARTNER_LOGOS.get(clientId) ?? null);
}
