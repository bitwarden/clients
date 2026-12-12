import { mock } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { AutofillOverlayVisibility } from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { InlineMenuVisibilitySetting } from "@bitwarden/common/autofill/types";
import { UriMatchStrategy } from "@bitwarden/common/models/domain/domain-service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";

import { flushPromises } from "../spec/testing-utils";

import {
  LOCKED_INLINE_MENU_LOGINS,
  LOCKED_INLINE_MENU_TOTP_PLACEHOLDER,
  LockedInlineMenuLogin,
  LockedInlineMenuLoginsService,
} from "./locked-inline-menu-logins.service";
import { LockedInlineMenuSettingsService } from "./locked-inline-menu-settings.service";

describe("LockedInlineMenuLoginsService", () => {
  const userId = "user-1" as UserId;

  let stateProvider: FakeStateProvider;
  let enabled$: BehaviorSubject<boolean>;
  let inlineMenuVisibility$: BehaviorSubject<InlineMenuVisibilitySetting>;
  let authStatus$: BehaviorSubject<AuthenticationStatus>;
  let cipherListViews$: BehaviorSubject<CipherView[] | null>;
  let service: LockedInlineMenuLoginsService;

  function buildLogin(overrides: Partial<CipherView> = {}, uris = ["https://example.com/login"]) {
    const cipher = new CipherView();
    cipher.id = "cipher-1";
    cipher.name = "Example";
    cipher.type = CipherType.Login;
    cipher.login.username = "user@example.com";
    cipher.login.password = "hunter2";
    cipher.login.totp = "otpauth://totp/secret";
    cipher.notes = "private notes";
    cipher.login.uris = uris.map((uri) => {
      const uriView = new LoginUriView();
      uriView.uri = uri;
      uriView.match = UriMatchStrategy.Host;
      return uriView;
    });
    return Object.assign(cipher, overrides);
  }

  async function storedLogins(): Promise<LockedInlineMenuLogin[]> {
    return (
      (await firstValueFrom(stateProvider.getUser(userId, LOCKED_INLINE_MENU_LOGINS).state$)) ?? []
    );
  }

  beforeEach(() => {
    const accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);
    enabled$ = new BehaviorSubject(true);
    inlineMenuVisibility$ = new BehaviorSubject<InlineMenuVisibilitySetting>(
      AutofillOverlayVisibility.OnFieldFocus,
    );
    authStatus$ = new BehaviorSubject<AuthenticationStatus>(AuthenticationStatus.Unlocked);
    cipherListViews$ = new BehaviorSubject<CipherView[] | null>(null);

    const authService = mock<AuthService>();
    authService.authStatusFor$.mockReturnValue(authStatus$);
    const cipherService = mock<CipherService>();
    cipherService.cipherListViews$.mockReturnValue(cipherListViews$);
    const settingsService = mock<LockedInlineMenuSettingsService>();
    settingsService.enabled$.mockImplementation((id) => {
      expect(id).toBe(userId);
      return enabled$;
    });
    const autofillSettingsService = mock<AutofillSettingsServiceAbstraction>();
    autofillSettingsService.inlineMenuVisibility$ = inlineMenuVisibility$;

    service = new LockedInlineMenuLoginsService(
      stateProvider,
      accountService,
      authService,
      cipherService,
      settingsService,
      autofillSettingsService,
      mock<LogService>(),
    );
    service.init();
  });

  it("stores each login's name, username and URIs, without its secrets", async () => {
    const cipher = buildLogin({ favorite: true });
    cipher.localData = { lastUsedDate: 1234 };

    cipherListViews$.next([cipher]);
    await flushPromises();

    const stored = await storedLogins();
    expect(stored).toEqual([
      {
        id: "cipher-1",
        name: "Example",
        username: "user@example.com",
        uris: [{ uri: "https://example.com/login", match: UriMatchStrategy.Host }],
        favorite: true,
        lastUsedDate: 1234,
        hasTotp: true,
      },
    ]);
    expect(JSON.stringify(stored)).not.toMatch(/hunter2|otpauth|private notes/);
  });

  it("leaves out logins that cannot be offered while locked", async () => {
    const card = buildLogin({ id: "card", type: CipherType.Card });
    const deleted = buildLogin({ id: "deleted", deletedDate: new Date() });
    const reprompt = buildLogin({ id: "reprompt", reprompt: CipherRepromptType.Password });
    const noUris = buildLogin({ id: "no-uris" }, []);
    const kept = buildLogin({ id: "kept" });

    cipherListViews$.next([card, deleted, reprompt, noUris, kept]);
    await flushPromises();

    expect((await storedLogins()).map((login) => login.id)).toEqual(["kept"]);
  });

  it("keeps the stored logins when the vault locks", async () => {
    cipherListViews$.next([buildLogin()]);
    await flushPromises();

    authStatus$.next(AuthenticationStatus.Locked);
    cipherListViews$.next(null);
    await flushPromises();

    expect(await storedLogins()).toHaveLength(1);
  });

  it("does not store anything while the setting is off", async () => {
    enabled$.next(false);
    cipherListViews$.next([buildLogin()]);
    await flushPromises();

    expect(await storedLogins()).toEqual([]);
  });

  it("clears the stored logins when the setting is turned off", async () => {
    cipherListViews$.next([buildLogin()]);
    await flushPromises();

    enabled$.next(false);
    await flushPromises();

    expect(await storedLogins()).toEqual([]);
  });

  it("clears the stored logins and stops offering them when the inline menu is turned off", async () => {
    cipherListViews$.next([buildLogin()]);
    await flushPromises();
    expect(await service.isEnabled(userId)).toBe(true);

    inlineMenuVisibility$.next(AutofillOverlayVisibility.Off);
    await flushPromises();

    expect(await storedLogins()).toEqual([]);
    expect(await service.isEnabled(userId)).toBe(false);
  });

  it("returns stored logins as cipher views that can be matched against a URL", async () => {
    cipherListViews$.next([buildLogin()]);
    await flushPromises();

    const [cipher] = await service.getCipherViews(userId);

    expect(cipher).toBeInstanceOf(CipherView);
    expect(cipher.id).toBe("cipher-1");
    expect(cipher.type).toBe(CipherType.Login);
    expect(cipher.login.username).toBe("user@example.com");
    expect(cipher.login.password).toBeUndefined();
    expect(cipher.login.totp).toBe(LOCKED_INLINE_MENU_TOTP_PLACEHOLDER);
    expect(cipher.login.matchesUri("https://example.com/other", new Set())).toBe(true);
    expect(cipher.login.matchesUri("https://other.com", new Set())).toBe(false);
  });

  it("leaves the TOTP placeholder off stored logins without a TOTP secret", async () => {
    cipherListViews$.next([buildLogin({ id: "no-totp" })]);
    cipherListViews$.value![0].login.totp = undefined;
    cipherListViews$.next([...cipherListViews$.value!]);
    await flushPromises();

    expect((await storedLogins())[0].hasTotp).toBe(false);
    const [cipher] = await service.getCipherViews(userId);
    expect(cipher.login.totp).toBeUndefined();
  });
});
