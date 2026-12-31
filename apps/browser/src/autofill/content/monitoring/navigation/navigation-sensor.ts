// Content scripts do not load the extension's polyfills, and `Symbol.dispose` is not yet in every
// supported browser.
import "core-js/actual/symbol/dispose";

import { EVENTS } from "@bitwarden/common/autofill/constants";

import { AutofillMessageCommand } from "../../../enums/autofill-message.enums";
import { sendExtensionMessage } from "../../../utils";
import { MonitoringCommand, Sensor } from "../enums";
import { AutofillSensor } from "../types";

/**
 * How long a captured load transition is held for the sensor to start and for its verification to
 * arrive, in milliseconds. The hold only bridges the gap between the scripts' arrival and the
 * background's first enabled set and verification, which follow the injection within moments. It is
 * generous rather than measured.
 */
export const LOAD_CAPTURE_EXPIRY_MS = 10_000;

/**
 * How often a live sensor compares the location with its reference location, in milliseconds.
 * Location changes that cancel out within one interval are not found.
 */
export const LOCATION_POLL_INTERVAL_MS = 500;

/** Whether `message` is the background's load verification. */
function isLoadVerified(message: unknown): boolean {
  return (
    typeof message === "object" &&
    message !== null &&
    "command" in message &&
    message.command === MonitoringCommand.LoadVerified
  );
}

/**
 * The navigation sensor. It captures the load transition when it is registered, and reports it when
 * three things hold: the background has verified it, the sensor is live, and the document's content
 * has loaded. The capture is discarded if verification and liveness do not both arrive within
 * `LOAD_CAPTURE_EXPIRY_MS`. While live, it reports each same-document navigation it finds.
 *
 * See `./model.md` for the semantics this class implements.
 */
export class NavigationSensor implements AutofillSensor<typeof Sensor.Navigation>, Disposable {
  private registered = false;
  private loadCaptured = false;
  private loadVerified = false;
  private loadCaptureExpiry: ReturnType<typeof setTimeout> | undefined;
  private pollInterval: ReturnType<typeof setInterval> | undefined;
  private referenceLocation: string | undefined;

  /** Whether the sensor is live. */
  get navigationLive(): boolean {
    return this.pollInterval !== undefined;
  }

  /**
   * Captures the load transition, unverified, and listens for its verification. Only the first
   * registration captures.
   */
  navigationRegistered(): void {
    if (this.registered) {
      return;
    }
    this.registered = true;

    this.loadCaptured = true;
    this.loadCaptureExpiry = setTimeout(this.discardLoad, LOAD_CAPTURE_EXPIRY_MS);
    chrome.runtime.onMessage.addListener(this.handleExtensionMessage);
  }

  /**
   * Starts the sensor. It takes the current location as its reference location, and reports a
   * captured load transition if it is verified, once the document's content has loaded. Idempotent.
   */
  startNavigation(): void {
    if (this.navigationLive) {
      return;
    }

    this.referenceLocation = globalThis.location.href;
    this.pollInterval = setInterval(this.pollLocation, LOCATION_POLL_INTERVAL_MS);
    this.releaseLoad();
  }

  /**
   * Stops the sensor. It stops looking at the location, discards its sensor-scoped state, and
   * reports nothing. Idempotent.
   */
  stopNavigation(): void {
    if (!this.navigationLive) {
      return;
    }

    clearInterval(this.pollInterval);
    this.pollInterval = undefined;
    this.referenceLocation = undefined;
    // Stopping discards sensor-scoped state, as the model's stop semantics require. A captured load,
    // and whether it was verified, are part of that state.
    this.discardLoad();
  }

  /**
   * The sensor's own disposal, called by the monitor when the monitor is disposed or disqualifies
   * it. It discards a load transition captured while inert, which stopping does not reach, and
   * stops listening for its verification.
   */
  [Symbol.dispose](): void {
    this.stopNavigation();
    this.discardLoad();
    chrome.runtime.onMessage.removeListener(this.handleExtensionMessage);
  }

  /** Verifies a captured load transition, and reports it if the sensor is live. */
  private readonly handleExtensionMessage = (message: unknown): void => {
    if (!isLoadVerified(message) || !this.loadCaptured) {
      return;
    }

    this.loadVerified = true;
    this.releaseLoad();
  };

  /**
   * Reports the captured load transition if it is verified and the sensor is live, after the
   * document's content has loaded. Until it is verified and the sensor is live, the load stays
   * captured, subject to `LOAD_CAPTURE_EXPIRY_MS`.
   */
  private releaseLoad(): void {
    if (!this.loadCaptured || !this.loadVerified || !this.navigationLive) {
      return;
    }

    // The load is verified and the sensor is live, so the hold ends. From here, the load is
    // discarded only by reporting it or by stopping.
    this.clearLoadCaptureExpiry();
    // A load report can resolve into a page-load fill, which acts on the page's fields. The fields
    // are not parsed before the document's content has loaded, so the report waits for it.
    if (globalThis.document.readyState === "loading") {
      globalThis.document.addEventListener(EVENTS.DOMCONTENTLOADED, this.reportLoad);
    } else {
      this.reportLoad();
    }
  }

  /** Reports the captured load transition, if the sensor still holds it, and discards it. */
  private readonly reportLoad = (): void => {
    if (!this.loadCaptured || !this.navigationLive) {
      return;
    }

    this.discardLoad();
    this.report();
  };

  /**
   * Discards the captured load. The sensor captures only once, so it also stops listening for a
   * verification it can no longer act on.
   */
  private readonly discardLoad = (): void => {
    chrome.runtime.onMessage.removeListener(this.handleExtensionMessage);
    this.loadCaptured = false;
    this.loadVerified = false;
    this.clearLoadCaptureExpiry();
    globalThis.document.removeEventListener(EVENTS.DOMCONTENTLOADED, this.reportLoad);
  };

  private clearLoadCaptureExpiry(): void {
    if (this.loadCaptureExpiry !== undefined) {
      clearTimeout(this.loadCaptureExpiry);
      this.loadCaptureExpiry = undefined;
    }
  }

  /** Reports a same-document navigation when the location differs from the reference location. */
  private readonly pollLocation = (): void => {
    const location = globalThis.location.href;
    if (location === this.referenceLocation) {
      return;
    }

    this.referenceLocation = location;
    this.report();
  };

  private report(): void {
    void sendExtensionMessage(AutofillMessageCommand.pageTransitionDetected);
  }
}
