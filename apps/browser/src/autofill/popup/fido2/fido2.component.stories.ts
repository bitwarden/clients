import { importProvidersFrom } from "@angular/core";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { provideRouter, RouterOutlet, Routes, withHashLocation } from "@angular/router";
import { applicationConfig, Decorator, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { SearchService } from "@bitwarden/common/vault/abstractions/search.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { DialogModule, ToastModule } from "@bitwarden/components";
import { PasswordRepromptService } from "@bitwarden/vault";

import { ZonedMessageListenerService } from "../../../platform/browser/zoned-message-listener.service";
import { PopupRouterCacheService } from "../../../platform/popup/view-cache/popup-router-cache.service";
import {
  BrowserFido2Message,
  BrowserFido2MessageTypes,
} from "../../fido2/services/browser-fido2-user-interface.service";
import { FillCipherPolicy } from "../../services/abstractions/fill-cipher-policy";

import { Fido2Component } from "./fido2.component";

const sessionId = "story-session";
const senderUrl = "https://accounts.example.com";

// `chrome.runtime` is undefined outside the extension runtime, and the popout announces itself to
// the background through it.
window.chrome = {
  ...window.chrome,
  runtime: { sendMessage: async () => {} },
} as unknown as typeof chrome;

const createLogin = (id: string, name: string, username: string) => {
  const cipher = new CipherView();
  cipher.id = id;
  cipher.name = name;
  cipher.type = CipherType.Login;
  cipher.login = new LoginView();
  cipher.login.username = username;
  const uri = new LoginUriView();
  uri.uri = senderUrl;
  cipher.login.uris = [uri];
  return cipher;
};

const logins = [
  createLogin("login-1", "Example", "jane.doe@example.com"),
  createLogin("login-2", "Example (work)", "jane.doe@work.example.com"),
];

const routes: Routes = [{ path: "fido2", component: Fido2Component }];

/** Opens the popout's route with the query parameters the background sends. */
const atPopoutUrl: Decorator = (storyFn, context) => {
  const query = new URLSearchParams({ sessionId, senderUrl, fallbackSupported: "true" });
  window.location.hash = `/fido2?${query.toString()}`;
  return storyFn(context);
};

/** Delivers the messages the background would send to the popout, in order. */
const receiving = (...messages: BrowserFido2Message[]): Decorator =>
  applicationConfig({
    providers: [
      {
        provide: ZonedMessageListenerService,
        useValue: { messageListener$: () => of(...messages) },
      },
    ],
  });

const confirmNewCredentialRequest: BrowserFido2Message = {
  type: BrowserFido2MessageTypes.ConfirmNewCredentialRequest,
  sessionId,
  credentialName: "Example",
  userName: "jane.doe@example.com",
  userHandle: "story-user-handle",
  userVerification: false,
  fallbackSupported: true,
  rpId: "example.com",
};

export default {
  title: "Browser/Autofill/Passkey Popout",
  component: Fido2Component,
  // The popup's root component hosts the toasts, so the story does too.
  render: () => ({
    template: `<router-outlet></router-outlet><bit-toast-container></bit-toast-container>`,
  }),
  decorators: [
    atPopoutUrl,
    moduleMetadata({ imports: [RouterOutlet, ToastModule] }),
    applicationConfig({
      providers: [
        provideNoopAnimations(),
        provideRouter(routes, withHashLocation()),
        importProvidersFrom(DialogModule),
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-id" }) } },
        { provide: FillCipherPolicy, useValue: { ciphers: async () => logins } },
        { provide: CipherService, useValue: {} },
        { provide: SearchService, useValue: {} },
        { provide: PasswordRepromptService, useValue: {} },
        { provide: PlatformUtilsService, useValue: { isSafari: () => false } },
        {
          provide: EnvironmentService,
          useValue: { environment$: of({ getIconsUrl: () => "https://icons.example.com" }) },
        },
        {
          provide: DomainSettingsService,
          useValue: {
            getUrlEquivalentDomains: () => of(new Set<string>()),
            neverDomains$: of({}),
            showFavicons$: of(false),
          },
        },
        { provide: LogService, useValue: { error: () => {}, warning: () => {} } },
        { provide: PopupRouterCacheService, useValue: { back: () => {} } },
      ],
    }),
  ],
} as Meta<Fido2Component>;

type Story = StoryObj<Fido2Component>;

/** A site asks to save a passkey and the vault has logins for it. */
export const ChooseLoginToSaveTo: Story = {
  decorators: [receiving(confirmNewCredentialRequest)],
};

/**
 * The passkey could not be saved to the chosen login because the server gave no response. The
 * logins stay listed so the user can choose again.
 */
export const ServerUnreachable: Story = {
  decorators: [
    receiving(
      confirmNewCredentialRequest,
      {
        type: BrowserFido2MessageTypes.InformServerUnreachableRequest,
        sessionId,
        fallbackSupported: true,
      },
      // The background asks again after telling the user.
      confirmNewCredentialRequest,
    ),
  ],
};
