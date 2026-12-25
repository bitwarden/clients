/**
 * Whether this code runs in Safari.
 *
 * Inside a browser extension the extension's own URL decides: only Safari serves extensions
 * from `safari-web-extension://`. The user agent is not a reliable signal there. Headless Chrome
 * reports `HeadlessChrome/` instead of `Chrome/`, and a user agent override or an embedded
 * Chromium can drop the `Chrome/` token altogether. Each of those used to be taken for Safari.
 *
 * Outside an extension (the web vault, for example) there is no extension URL, so the user
 * agent is the only signal left.
 */
export function isBrowserSafariApi(): boolean {
  const runtime = (globalThis as any).chrome?.runtime;
  if (typeof runtime?.getURL === "function") {
    return runtime.getURL("").startsWith("safari-web-extension:");
  }

  return (
    navigator.userAgent.indexOf(" Safari/") !== -1 &&
    navigator.userAgent.indexOf(" Chrome/") === -1 &&
    navigator.userAgent.indexOf(" Chromium/") === -1
  );
}
