import { ActivatedRoute } from "@angular/router";
import { mock } from "jest-mock-extended";
import { of, Subject } from "rxjs";

import { TwoFactorProviderType } from "@bitwarden/common/auth/enums/two-factor-provider-type";
import { TwoFactorService } from "@bitwarden/common/auth/two-factor";
import { WebAuthnIFrame } from "@bitwarden/common/auth/webauthn-iframe";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
// eslint-disable-next-line no-restricted-imports -- This test uses the type only.
import type { ToastService } from "@bitwarden/components";

import {
  TwoFactorAuthWebAuthnComponentService,
  WebAuthnSystemBrowserResult,
} from "./two-factor-auth-webauthn-component.service";
import { TwoFactorAuthWebAuthnComponent } from "./two-factor-auth-webauthn.component";

jest.mock("@bitwarden/common/auth/webauthn-iframe");

describe("TwoFactorAuthWebAuthnComponent macOS handoff", () => {
  const challenge = "current-challenge";
  const providerData = { challenge };
  const assertionFor = (value: string) =>
    JSON.stringify({
      response: {
        clientDataJson: Utils.fromB64toUrlB64(
          Utils.fromUtf8ToB64(JSON.stringify({ type: "webauthn.get", challenge: value })),
        ),
      },
    });

  let result$: Subject<WebAuthnSystemBrowserResult>;
  let component: TwoFactorAuthWebAuthnComponent;
  const platform = mock<PlatformUtilsService>();
  const twoFactor = mock<TwoFactorService>();
  const handler = mock<TwoFactorAuthWebAuthnComponentService>();
  const toast = mock<ToastService>();

  beforeEach(async () => {
    jest.resetAllMocks();
    result$ = new Subject<WebAuthnSystemBrowserResult>();
    platform.supportsWebAuthn.mockReturnValue(true);
    twoFactor.getProviders.mockResolvedValue(
      new Map([[TwoFactorProviderType.WebAuthn, providerData]]),
    );
    handler.shouldUseSystemBrowser.mockReturnValue(true);
    handler.listenForSystemBrowserResult$.mockReturnValue(result$);
    const environment = { getWebVaultUrl: () => "https://vault.example.com" } as Environment;
    const environmentService = Object.assign(mock<EnvironmentService>(), {
      environment$: of(environment),
    });
    component = new TwoFactorAuthWebAuthnComponent(
      mock<I18nService>(),
      platform,
      window,
      environmentService,
      twoFactor,
      mock<ActivatedRoute>(),
      toast,
      handler,
      mock<LogService>(),
    );

    await component.ngOnInit();
  });

  afterEach(() => {
    component.ngOnDestroy();
  });

  it("ignores callbacks before launch and submissions for a different challenge", async () => {
    const emit = jest.spyOn(component.webAuthnResultEmitter, "emit");
    result$.next({ token: assertionFor(challenge) });
    await component.launchSystemBrowser();
    result$.next({ token: assertionFor("previous-challenge") });
    result$.next({ token: "malformed" });

    expect(emit).not.toHaveBeenCalled();
  });

  it("submits a matching browser assertion only once", async () => {
    const emit = jest.spyOn(component.webAuthnResultEmitter, "emit");
    const token = assertionFor(challenge);
    await component.launchSystemBrowser();
    result$.next({ token });
    result$.next({ token });

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith({ token });
  });

  it("ends a canceled browser attempt and permits retrying", async () => {
    const emit = jest.spyOn(component.webAuthnResultEmitter, "emit");
    const token = assertionFor(challenge);
    await component.launchSystemBrowser();
    result$.next({ error: "NotAllowedError" });
    result$.next({ token });

    expect(toast.showToast).toHaveBeenCalledTimes(1);
    expect(emit).not.toHaveBeenCalled();

    await component.launchSystemBrowser();
    result$.next({ token });
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it("falls back to the existing iframe flow when the user chooses the in-app security key", async () => {
    const emit = jest.spyOn(component.webAuthnResultEmitter, "emit");
    await component.launchSystemBrowser();
    await component.useSecurityKeyInApp();
    result$.next({ token: assertionFor(challenge) });
    await component.authWebAuthn();

    expect(component.webAuthnInSystemBrowser).toBe(false);
    expect(jest.mocked(WebAuthnIFrame).mock.instances[0].init).toHaveBeenCalledWith(providerData);
    expect(emit).not.toHaveBeenCalled();
  });
});
