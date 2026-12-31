import { MockProxy, mock } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, of } from "rxjs";

import { DeviceType } from "@bitwarden/common/enums";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";

import { DesktopTwoFactorAuthWebAuthnComponentService } from "./desktop-two-factor-auth-webauthn-component.service";

describe("DesktopTwoFactorAuthWebAuthnComponentService", () => {
  let service: DesktopTwoFactorAuthWebAuthnComponentService;
  let messageListener: MockProxy<MessageListener>;
  let environmentService: MockProxy<EnvironmentService>;
  let i18nService: MockProxy<I18nService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  beforeEach(() => {
    messageListener = mock<MessageListener>();
    environmentService = mock<EnvironmentService>();
    i18nService = mock<I18nService>();
    platformUtilsService = mock<PlatformUtilsService>();

    service = new DesktopTwoFactorAuthWebAuthnComponentService(
      messageListener,
      environmentService,
      i18nService,
      platformUtilsService,
    );
  });

  describe("shouldUseSystemBrowser", () => {
    it.each([
      [DeviceType.MacOsDesktop, true],
      [DeviceType.WindowsDesktop, false],
      [DeviceType.LinuxDesktop, false],
    ])("for device %s returns %s", (device, expected) => {
      platformUtilsService.getDevice.mockReturnValue(device);

      expect(service.shouldUseSystemBrowser()).toBe(expected);
    });
  });

  describe("launchSystemBrowser", () => {
    it("launches the mobile connector with a deep link return and the provider data", async () => {
      const environment = {
        getWebVaultUrl: () => "https://vault.example.com",
      } as Environment;
      environmentService.environment$ = of(environment);
      i18nService.t.mockImplementation((key) => key);
      const providerData = { challenge: "abc", allowCredentials: [] as unknown[] };

      await service.launchSystemBrowser(providerData);

      const launched = new URL(platformUtilsService.launchUri.mock.calls[0][0]);
      expect(launched.origin + launched.pathname).toBe(
        "https://vault.example.com/webauthn-mobile-connector.html",
      );
      expect(launched.searchParams.get("deeplinkScheme")).toBe("bitwarden");
      // The connector treats a request without a version as the v2 format
      expect(launched.searchParams.has("v")).toBe(false);
      expect(JSON.parse(atob(launched.searchParams.get("data")!))).toEqual({
        data: JSON.stringify(providerData),
        btnText: "readSecurityKey",
        btnReturnText: "returnToBitwarden",
      });
    });
  });

  describe("listenForSystemBrowserResult$", () => {
    it("maps connector data to a token", async () => {
      messageListener.messages$.mockReturnValue(
        new BehaviorSubject({ data: "assertion", error: null as string | null }),
      );

      await expect(firstValueFrom(service.listenForSystemBrowserResult$())).resolves.toEqual({
        token: "assertion",
        error: undefined,
      });
    });

    it("maps connector errors", async () => {
      messageListener.messages$.mockReturnValue(
        new BehaviorSubject({ data: null as string | null, error: "NotAllowedError" }),
      );

      await expect(firstValueFrom(service.listenForSystemBrowserResult$())).resolves.toEqual({
        token: undefined,
        error: "NotAllowedError",
      });
    });
  });
});
