import { Observable } from "rxjs";

/**
 * The outcome of a WebAuthn 2FA ceremony that was completed in the system browser.
 */
export interface WebAuthnSystemBrowserResult {
  token?: string;
  error?: string;
}

/**
 * A service that manages all cross client functionality for the WebAuthn 2FA component.
 */
export abstract class TwoFactorAuthWebAuthnComponentService {
  /**
   * Determines if the WebAuthn 2FA should be opened in a new tab or can be completed in the current tab.
   * In a browser extension context, we open WebAuthn in a new web client tab.
   */
  abstract shouldOpenWebAuthnInNewTab(): boolean;

  /**
   * Determines if the WebAuthn 2FA should be completed in the system browser, with the result
   * returned to the client through a deep link.
   */
  abstract shouldUseSystemBrowser(): boolean;

  /**
   * Opens the WebAuthn connector in the system browser.
   * @param providerData The WebAuthn challenge data for the current login attempt.
   */
  abstract launchSystemBrowser(providerData: unknown): Promise<void>;

  /**
   * Emits the result of each WebAuthn ceremony completed in the system browser.
   */
  abstract listenForSystemBrowserResult$(): Observable<WebAuthnSystemBrowserResult>;
}
