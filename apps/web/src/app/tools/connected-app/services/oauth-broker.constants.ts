/**
 * `sessionStorage` key prefixes for the "Login with Bitwarden" PSK handoff. Shared so the Angular
 * broker-state service (which writes the handoff) and the static completion connector (which reads
 * it) have a single source of truth — a drift between the two would silently break the handoff.
 */
export const OAUTH_BROKER_PSK_KEY_PREFIX = "oauthBrokerPsk:";
export const OAUTH_BROKER_REDIRECT_KEY_PREFIX = "oauthBrokerRedirect:";
