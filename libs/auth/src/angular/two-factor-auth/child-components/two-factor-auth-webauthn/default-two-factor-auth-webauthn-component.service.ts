import { EMPTY, Observable } from "rxjs";

import {
  TwoFactorAuthWebAuthnComponentService,
  WebAuthnSystemBrowserResult,
} from "./two-factor-auth-webauthn-component.service";

export class DefaultTwoFactorAuthWebAuthnComponentService implements TwoFactorAuthWebAuthnComponentService {
  /**
   * Default implementation is to not open in a new tab.
   */
  shouldOpenWebAuthnInNewTab(): boolean {
    return false;
  }

  /**
   * Default implementation is to complete WebAuthn inside the client.
   */
  shouldUseSystemBrowser(): boolean {
    return false;
  }

  async launchSystemBrowser(providerData: unknown): Promise<void> {
    return;
  }

  listenForSystemBrowserResult$(): Observable<WebAuthnSystemBrowserResult> {
    return EMPTY;
  }
}
