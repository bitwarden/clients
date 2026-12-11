// "Login with Bitwarden" completion/broker connector. This is the registered OAuth `redirect_uri`.
//
// Identity redirects here with `?code&state` (plus `iss`) on success, or `?error&state` on failure,
// after the user consents. Running at a real path (not the Angular hash router), it:
//   1. reads `code`/`state`/`iss` (or `error`) from the query,
//   2. retrieves the plaintext PSK the consent page stashed in sessionStorage (keyed by `state`),
//   3. forwards the browser to the agent's loopback with `code`/`state`/`iss` in the query and the PSK
//      in the URL **fragment** (`#psk=...`), then removes the PSK from sessionStorage. On an error
//      response it forwards `error`/`error_description` instead (never a PSK) so the agent stops waiting.
//
// The PSK rides the fragment only, so it never reaches any server. Forwarding is restricted to
// loopback http(s) addresses to prevent leaking the secret via an open redirect or non-http scheme.

import {
  OAUTH_BROKER_PSK_KEY_PREFIX,
  OAUTH_BROKER_REDIRECT_KEY_PREFIX,
} from "../app/tools/connected-app/services/oauth-broker.constants";

import { TranslationService } from "./translation.service";

type StateKind = "success" | "error";

// This standalone page has no access to the user's saved theme, so it follows the system setting.
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => {
  document.documentElement.classList.toggle("theme_dark", systemDark.matches);
  document.documentElement.classList.toggle("theme_light", !systemDark.matches);
};
applyTheme();
systemDark.addEventListener("change", applyTheme);

window.addEventListener("load", () => {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const error = params.get("error");
  const errorDescription = params.get("error_description");
  // RFC 9207 authorization-server issuer identification: forward it so the agent can validate it.
  const iss = params.get("iss");

  if (!state) {
    if (error != null) {
      void showState("error", "oauthAuthorizationFailedMessage", error);
    } else {
      void showState("error", "oauthMissingResponseMessage");
    }
    return;
  }

  // Retrieve and immediately clear the plaintext PSK + agent loopback stashed by the consent page.
  const psk = sessionStorage.getItem(OAUTH_BROKER_PSK_KEY_PREFIX + state);
  sessionStorage.removeItem(OAUTH_BROKER_PSK_KEY_PREFIX + state);
  const agentRedirect = sessionStorage.getItem(OAUTH_BROKER_REDIRECT_KEY_PREFIX + state);
  sessionStorage.removeItem(OAUTH_BROKER_REDIRECT_KEY_PREFIX + state);

  const canForward = agentRedirect != null && isLoopback(agentRedirect);

  // On an error response, forward the failure to the agent (never a PSK) so it stops waiting.
  if (error != null) {
    if (canForward) {
      forward(
        agentRedirect,
        buildQuery({ error, error_description: errorDescription, state, iss }),
      );
    } else {
      void showState("error", "oauthAuthorizationFailedMessage", error);
    }
    return;
  }

  if (!code) {
    void showState("error", "oauthMissingResponseMessage");
    return;
  }

  if (psk == null) {
    void showState("error", "oauthMissingHandoffMessage");
    return;
  }

  if (canForward) {
    // PSK rides the fragment only (never the query/server); code/state/iss ride the query.
    forward(agentRedirect, buildQuery({ code, state, iss }), psk);
    return;
  }

  // No (valid) agent loopback available — e.g. a manual/dev run. Confirm completion without ever
  // rendering the PSK, which has already been consumed from sessionStorage.
  void showState("success", "oauthConnectedMessage");
});

/** Navigates to the agent loopback, appending the query and, when present, the PSK in the fragment. */
function forward(agentRedirect: string, query: string, psk?: string): void {
  const separator = agentRedirect.includes("?") ? "&" : "?";
  const fragment = psk != null ? `#psk=${encodeURIComponent(psk)}` : "";
  window.location.href = `${agentRedirect}${separator}${query}${fragment}`;
}

/** Builds a query string from the defined, non-empty params, URL-encoding keys and values. */
function buildQuery(params: Record<string, string | null | undefined>): string {
  return Object.entries(params)
    .filter(([, value]) => value != null && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value as string)}`)
    .join("&");
}

/**
 * Only forward to loopback addresses, so a bad redirect can't exfiltrate the PSK. The scheme is pinned
 * to http(s) so a non-http URL that carries a loopback "host" (e.g. `javascript://localhost/...`)
 * can't run script on the vault origin or otherwise capture the secret.
 */
function isLoopback(url: string): boolean {
  try {
    const parsed = new URL(url);
    const loopbackHost =
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "localhost" ||
      parsed.hostname === "[::1]";
    return loopbackHost && (parsed.protocol === "http:" || parsed.protocol === "https:");
  } catch {
    return false;
  }
}

function setText(id: string, text: string, visible = true): void {
  const el = document.getElementById(id);
  if (el == null) {
    return;
  }
  el.textContent = text;
  el.classList.toggle("tw-hidden", !visible);
}

const FALLBACK_MESSAGES: Record<string, string> = {
  oauthConnected: "Authorization complete",
  oauthConnectedMessage: "Bitwarden finished authorizing the request.",
  oauthConnectionFailed: "Connection failed",
  oauthAuthorizationFailedMessage:
    "Bitwarden couldn't connect your app. Go back to your app and try again.",
  oauthMissingResponseMessage:
    "We didn't get a response from the sign-in. Go back to your app and try again.",
  oauthMissingHandoffMessage:
    "Bitwarden couldn't finish connecting your app. Go back to your app and try again.",
  oauthErrorCode: "Error code: __PLACEHOLDER__",
  youMayCloseThisWindow: "You may close this window",
};

async function showState(kind: StateKind, messageKey: string, errorCode?: string): Promise<void> {
  const i18n = new TranslationService(navigator.language, "locales");
  let translate: (id: string, p1?: string) => string = (id, p1) =>
    FALLBACK_MESSAGES[id]?.replace("__PLACEHOLDER__", p1 ?? "") ?? id;
  try {
    await i18n.init();
    translate = (id, p1) => i18n.t(id, p1);
  } catch {
    // Fall back to the English strings below so the pending state is always replaced.
  }

  document.getElementById("icon-pending")?.classList.add("tw-hidden");
  document.getElementById("icon-success")?.classList.toggle("tw-hidden", kind !== "success");
  document.getElementById("icon-error")?.classList.toggle("tw-hidden", kind !== "error");
  document.getElementById("status")?.setAttribute("role", kind === "error" ? "alert" : "status");

  setText("title", translate(kind === "success" ? "oauthConnected" : "oauthConnectionFailed"));
  setText("message", translate(messageKey));
  setText(
    "detail",
    errorCode != null ? translate("oauthErrorCode", errorCode) : "",
    errorCode != null,
  );
  setText("hint", translate("youMayCloseThisWindow"));
}
