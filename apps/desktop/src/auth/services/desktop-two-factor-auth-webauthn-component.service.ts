import { firstValueFrom, map, Observable } from "rxjs";

import {
  DefaultTwoFactorAuthWebAuthnComponentService,
  TwoFactorAuthWebAuthnComponentService,
  WebAuthnSystemBrowserResult,
} from "@bitwarden/auth/angular";
import { DeviceType } from "@bitwarden/common/enums";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CommandDefinition, MessageListener } from "@bitwarden/common/platform/messaging";
import { Utils } from "@bitwarden/common/platform/misc/utils";

export const WEBAUTHN_2FA_RESULT_COMMAND = new CommandDefinition<{
  data: string | null;
  error: string | null;
}>("webAuthn2faCallback");

export class DesktopTwoFactorAuthWebAuthnComponentService
  extends DefaultTwoFactorAuthWebAuthnComponentService
  implements TwoFactorAuthWebAuthnComponentService
{
  constructor(
    private messageListener: MessageListener,
    private environmentService: EnvironmentService,
    private i18nService: I18nService,
    private platformUtilsService: PlatformUtilsService,
  ) {
    super();
  }

  /**
   * Electron on macOS has no UI for passkeys, Touch ID or security key PINs, so the ceremony
   * is completed by the system browser, which returns the result through a deep link.
   */
  override shouldUseSystemBrowser(): boolean {
    return this.platformUtilsService.getDevice() === DeviceType.MacOsDesktop;
  }

  override async launchSystemBrowser(providerData: unknown): Promise<void> {
    const env = await firstValueFrom(this.environmentService.environment$);
    const params = new URLSearchParams({
      data: Utils.fromUtf8ToB64(
        JSON.stringify({
          data: JSON.stringify(providerData),
          btnText: this.i18nService.t("readSecurityKey"),
          btnReturnText: this.i18nService.t("returnToBitwarden"),
        }),
      ),
      deeplinkScheme: "bitwarden",
    });

    this.platformUtilsService.launchUri(
      `${env.getWebVaultUrl()}/webauthn-mobile-connector.html?${params}`,
    );
  }

  override listenForSystemBrowserResult$(): Observable<WebAuthnSystemBrowserResult> {
    return this.messageListener.messages$(WEBAUTHN_2FA_RESULT_COMMAND).pipe(
      map((msg) => ({
        token: msg.data ?? undefined,
        error: msg.error ?? undefined,
      })),
    );
  }
}
