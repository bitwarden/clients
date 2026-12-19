import { IframeAllowAttribute, scrapeIframeAllowAttributes } from "./iframe-allow-scraper";

/**
 * Background-bound command for reporting scraped iframe `allow=` attributes.
 * Imported by the background-side orchestrator to keep the contract in one place.
 */
export const PERMISSIONS_POLICY_REPORT_COMMAND = "permissionsPolicyReportFrameAttributes";

/**
 * Send function shape. Matches `sendExtensionMessage(command, options)` from
 * `apps/browser/src/autofill/utils`; declared narrowly here so the reporter
 * doesn't have a hard dependency on that module's full surface.
 */
export type SendReportFn = (
  command: string,
  payload: { iframes: IframeAllowAttribute[] },
) => unknown;

/**
 * Scrape the document's iframe `allow=` attributes and post them to the
 * background, then keep the background's copy current as the page changes.
 *
 * The first report waits for `DOMContentLoaded` so iframes declared in the
 * HTML are present. After that, a `MutationObserver` re-reports whenever an
 * iframe is added or removed, or an iframe's `allow`, `src`, or `srcdoc` attribute
 * changes. Single-page apps commonly insert the delegated WebAuthn iframe long
 * after load (for example, in a dialog opened by a user action); without the
 * observer the background never learns that iframe's `allow=` attribute and
 * the Permissions Policy gate rejects a request the browser itself would allow.
 *
 * Reports are coalesced into one per microtask and are only sent when the
 * scraped list differs from the last one sent, so pages that churn unrelated
 * DOM, or re-render the same iframes, don't generate extra messages.
 *
 * No-op when the document has no iframes: nothing is sent until one appears.
 *
 * @returns A function that stops observing the document.
 */
export function reportIframeAttributesWhenReady(doc: Document, send: SendReportFn): () => void {
  let lastReport: string | undefined;
  let reportQueued = false;
  let observer: MutationObserver | undefined;
  let stopped = false;

  const report = () => {
    reportQueued = false;
    if (stopped) {
      return;
    }
    const iframes = scrapeIframeAllowAttributes(doc);
    if (iframes.length === 0 && lastReport === undefined) {
      return;
    }
    const serialized = JSON.stringify(iframes);
    if (serialized === lastReport) {
      return;
    }
    lastReport = serialized;
    send(PERMISSIONS_POLICY_REPORT_COMMAND, { iframes });
  };

  const queueReport = () => {
    if (reportQueued) {
      return;
    }
    reportQueued = true;
    queueMicrotask(report);
  };

  const observe = () => {
    if (stopped || typeof MutationObserver === "undefined") {
      return;
    }
    observer = new MutationObserver((mutations) => {
      if (mutations.some(affectsIframes)) {
        queueReport();
      }
    });
    observer.observe(doc, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["allow", "src", "srcdoc"],
    });
  };

  const start = () => {
    report();
    observe();
  };

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  return () => {
    stopped = true;
    doc.removeEventListener("DOMContentLoaded", start);
    observer?.disconnect();
  };
}

/**
 * Whether a mutation could change the result of `scrapeIframeAllowAttributes`.
 */
function affectsIframes(mutation: MutationRecord): boolean {
  if (mutation.type === "attributes") {
    return isIframe(mutation.target);
  }
  return (
    Array.from(mutation.addedNodes).some(containsIframe) ||
    Array.from(mutation.removedNodes).some(containsIframe)
  );
}

function isIframe(node: Node): boolean {
  return node.nodeType === Node.ELEMENT_NODE && (node as Element).localName === "iframe";
}

function containsIframe(node: Node): boolean {
  if (isIframe(node)) {
    return true;
  }
  return (
    node.nodeType === Node.ELEMENT_NODE &&
    (node as Element).getElementsByTagName("iframe").length > 0
  );
}
