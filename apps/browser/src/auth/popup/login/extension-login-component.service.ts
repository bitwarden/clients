// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { DefaultLoginComponentService, LoginComponentService } from "@bitwarden/auth/angular";
import { SsoLoginServiceAbstraction } from "@bitwarden/common/auth/abstractions/sso-login.service.abstraction";
import { SsoUrlService } from "@bitwarden/common/auth/sso-login";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { PasswordGenerationServiceAbstraction } from "@bitwarden/generator-legacy";
// eslint-disable-next-line no-restricted-imports
import { CryptoFunctionService } from "@bitwarden/legacy-crypto";

import { ExtensionAnonLayoutWrapperDataService } from "../../../popup/components/extension-anon-layout-wrapper/extension-anon-layout-wrapper-data.service";

@Injectable()
export class ExtensionLoginComponentService
  extends DefaultLoginComponentService
  implements LoginComponentService
{
  constructor(
    cryptoFunctionService: CryptoFunctionService,
    environmentService: EnvironmentService,
    passwordGenerationService: PasswordGenerationServiceAbstraction,
    platformUtilsService: PlatformUtilsService,
    ssoLoginService: SsoLoginServiceAbstraction,
    private extensionAnonLayoutWrapperDataService: ExtensionAnonLayoutWrapperDataService,
    private ssoUrlService: SsoUrlService,
  ) {
    super(
      cryptoFunctionService,
      environmentService,
      passwordGenerationService,
      platformUtilsService,
      ssoLoginService,
    );
  }

  /**
   * On the extension, redirecting to the SSO login page is done via a new browser window, opened
   * to the SSO component on the web client.
   * @param email the email of the user trying to log in, used to look up the org SSO identifier
   * @param state the state that will be used to verify the SSO login, which needs to be passed to the IdP
   * @param codeChallenge the challenge that will be verified after the code is returned from the IdP, which needs to be passed to the IdP
   */
  protected override async redirectToSso(
    email: string,
    state: string,
    codeChallenge: string,
    orgSsoIdentifier?: string,
  ): Promise<void> {
    // The login screen (environment selector, SSO-required state) reads the global
    // environment, so the SSO redirect must use it too. environment$ prefers the active
    // account's environment, which can disagree on the login screen (e.g. a stale
    // logged-out account) and send the user to the cloud vault instead of their
    // self-hosted server.
    const env = await firstValueFrom(this.environmentService.globalEnvironment$);
    const webVaultUrl = env.getWebVaultUrl();

    const redirectUri = webVaultUrl + "/sso-connector.html";

    const webAppSsoUrl = this.ssoUrlService.buildSsoUrl(
      webVaultUrl,
      this.clientType,
      redirectUri,
      state,
      codeChallenge,
      email,
      orgSsoIdentifier,
    );

    this.platformUtilsService.launchUri(webAppSsoUrl);
  }

  showBackButton(showBackButton: boolean): void {
    this.extensionAnonLayoutWrapperDataService.setAnonLayoutWrapperData({ showBackButton });
  }

  /**
   * Enable passkey login support for chromium-based browsers only.
   * Neither Firefox nor safari support overriding the relying party ID in an extension.
   *
   * https://github.com/w3c/webextensions/issues/238
   *
   * Tracking links:
   * https://bugzilla.mozilla.org/show_bug.cgi?id=1956484
   * https://developer.apple.com/forums/thread/774351
   */
  isLoginWithPasskeySupported(): boolean {
    return this.platformUtilsService.isChromium();
  }
}
