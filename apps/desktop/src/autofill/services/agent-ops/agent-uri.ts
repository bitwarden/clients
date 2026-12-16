import { stripUnsafeText } from "./agent-text";

export type UriLabels = { nonAscii: string; userinfo: string };

/**
 * One dialog line for a login URI: the text as typed, then the scheme and the ASCII (punycode)
 * host the URL parser resolves it to, with a warning for a non-ASCII host or a username or
 * password before the host. The vault form has no scheme allowlist, so none is applied here.
 */
export function describeUri(raw: string, labels: UriLabels): string {
  const typed = stripUnsafeText(raw);
  let url: URL;
  let schemeless = false;
  try {
    url = new URL(typed);
  } catch {
    try {
      schemeless = true;
      url = new URL(`https://${typed}`);
    } catch {
      return typed;
    }
  }
  const host = url.hostname;
  if (host === "") {
    return typed;
  }
  const warnings: string[] = [];
  if (host.split(".").some((label) => label.startsWith("xn--"))) {
    warnings.push(labels.nonAscii);
  }
  if (url.username !== "" || url.password !== "") {
    warnings.push(labels.userinfo);
  }
  const resolved = schemeless ? host : `${url.protocol}//${host}`;
  return [
    typed.toLowerCase().startsWith(resolved) ? typed : `${typed} (${resolved})`,
    ...warnings,
  ].join(" - ");
}
