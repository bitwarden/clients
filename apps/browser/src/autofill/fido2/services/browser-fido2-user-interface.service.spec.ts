import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Observable, of, Subject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { SharedUnlockSettingsService } from "@bitwarden/common/key-management/shared-unlock";
import { UserRequestedFallbackAbortReason } from "@bitwarden/common/platform/abstractions/fido2/fido2-client.service.abstraction";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { BiometricStateService } from "@bitwarden/key-management";
import { StateProvider } from "@bitwarden/state";

import { BrowserApi } from "../../../platform/browser/browser-api";
// FIXME (PM-22628): Popup imports are forbidden in background
// eslint-disable-next-line no-restricted-imports
import * as vaultPopoutWindow from "../../../vault/popup/utils/vault-popout-window";

import {
  BrowserFido2Message,
  BrowserFido2MessageTypes,
  BrowserFido2ParentWindowReference,
  BrowserFido2UserInterfaceService,
  BrowserFido2UserInterfaceSession,
} from "./browser-fido2-user-interface.service";

jest.mock("../../../vault/popup/utils/vault-popout-window");

describe("BrowserFido2UserInterfaceSession", () => {
  const openFido2Popout = jest.mocked(vaultPopoutWindow.openFido2Popout);
  const closeFido2Popout = jest.mocked(vaultPopoutWindow.closeFido2Popout);
  const fido2ToolbarPopupClosed$ = jest.mocked(vaultPopoutWindow.fido2ToolbarPopupClosed$);
  const tab = { id: 1, windowId: 2 } as BrowserFido2ParentWindowReference;
  const flush = () => new Promise((resolve) => setTimeout(resolve));

  let messages$: Subject<BrowserFido2Message>;
  let toolbarPopupClosed$: Subject<void>;
  let abortController: AbortController;
  let session: BrowserFido2UserInterfaceSession;
  let showInToolbarPopup$: BehaviorSubject<boolean>;
  let biometricUnlockEnabled$: BehaviorSubject<boolean>;
  let sharedWithDesktop$: BehaviorSubject<boolean>;
  let passkeyUnlock$: BehaviorSubject<unknown>;
  let authService: MockProxy<AuthService>;

  beforeEach(async () => {
    messages$ = new Subject();
    toolbarPopupClosed$ = new Subject();
    abortController = new AbortController();
    jest.spyOn(BrowserApi, "messageListener$").mockReturnValue(messages$ as Observable<unknown>);
    jest.spyOn(BrowserApi, "sendMessage").mockResolvedValue(undefined);
    jest.spyOn(BrowserApi, "tabSendMessageData").mockResolvedValue(undefined);
    Object.assign(chrome.windows, {
      onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
    });
    openFido2Popout.mockReset().mockResolvedValue(undefined);
    closeFido2Popout.mockReset().mockResolvedValue(undefined);
    fido2ToolbarPopupClosed$.mockReset().mockReturnValue(toolbarPopupClosed$);

    showInToolbarPopup$ = new BehaviorSubject(true);
    biometricUnlockEnabled$ = new BehaviorSubject(false);
    sharedWithDesktop$ = new BehaviorSubject(false);
    passkeyUnlock$ = new BehaviorSubject<unknown>(null);
    authService = mock<AuthService>();
    authService.getAuthStatus.mockResolvedValue(AuthenticationStatus.Unlocked);

    session = (await new BrowserFido2UserInterfaceService(
      authService,
      { activeAccount$: of({ id: "user" }) } as unknown as AccountService,
      {
        biometricUnlockEnabled$: () => biometricUnlockEnabled$,
      } as unknown as BiometricStateService,
      {
        showPasskeyPromptsInToolbarPopup$: showInToolbarPopup$,
      } as unknown as VaultSettingsService,
      {
        allowSharingUnlockStateWithDesktop$: () => sharedWithDesktop$,
      } as unknown as SharedUnlockSettingsService,
      { getUserState$: () => passkeyUnlock$ } as unknown as StateProvider,
    ).newSession(true, tab, abortController)) as BrowserFido2UserInterfaceSession;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const pick = () =>
    session.pickCredential({
      cipherIds: ["cipher"],
      userVerification: false,
      assumeUserPresence: false,
      masterPasswordRepromptRequired: false,
    });

  const defaults = {
    setting: true,
    locked: true,
    firefox: false,
    biometrics: false,
    sharedWithDesktop: false,
    passkeyUnlock: false,
  };

  it.each([
    { expected: true, name: "a locked vault without system unlock", state: {} },
    { expected: false, name: "the setting turned off", state: { setting: false, locked: false } },
    { expected: false, name: "biometric unlock", state: { biometrics: true } },
    { expected: false, name: "unlock shared with desktop", state: { sharedWithDesktop: true } },
    { expected: false, name: "passkey unlock", state: { passkeyUnlock: true } },
    {
      expected: true,
      name: "passkey unlock in Firefox, which does not offer it",
      state: { passkeyUnlock: true, firefox: true },
    },
    {
      expected: true,
      name: "an unlocked vault with every system unlock",
      state: { locked: false, biometrics: true, sharedWithDesktop: true, passkeyUnlock: true },
    },
  ])("prefers the toolbar popup=$expected with $name", async ({ expected, state }) => {
    const values = { ...defaults, ...state };
    jest.replaceProperty(BrowserApi, "isFirefox", values.firefox);
    showInToolbarPopup$.next(values.setting);
    biometricUnlockEnabled$.next(values.biometrics);
    sharedWithDesktop$.next(values.sharedWithDesktop);
    passkeyUnlock$.next(values.passkeyUnlock ? { options: [{}] } : null);
    authService.getAuthStatus.mockResolvedValue(
      values.locked ? AuthenticationStatus.Locked : AuthenticationStatus.Unlocked,
    );

    const result = pick().catch((error: unknown) => error);
    await flush();

    expect(openFido2Popout).toHaveBeenCalledWith(
      tab,
      expect.objectContaining({ preferToolbarPopup: expected }),
    );
    abortController.abort();
    await result;
  });

  it("opens nothing when the session is aborted before the prompt opens", async () => {
    const result = pick().catch((error: unknown) => error);
    abortController.abort();
    await result;
    await flush();

    expect(openFido2Popout).not.toHaveBeenCalled();
  });

  it("falls back to the browser when the toolbar popup is dismissed", async () => {
    const result = pick().catch((error: unknown) => error);
    await flush();

    toolbarPopupClosed$.next();
    await result;
    await flush();

    expect(abortController.signal.reason).toBe(UserRequestedFallbackAbortReason);
    expect(closeFido2Popout).toHaveBeenCalledWith(session.sessionId);
  });

  it("does not abort when the toolbar popup closes after the session has finished", async () => {
    const result = pick();
    await flush();
    messages$.next({
      type: BrowserFido2MessageTypes.ConnectResponse,
      sessionId: session.sessionId,
    });
    await flush();
    messages$.next({
      type: BrowserFido2MessageTypes.PickCredentialResponse,
      sessionId: session.sessionId,
      cipherId: "cipher",
      userVerified: true,
    });

    expect(await result).toEqual({ cipherId: "cipher", userVerified: true });
    await session.close();
    toolbarPopupClosed$.next();
    await flush();

    expect(abortController.signal.aborted).toBe(false);
  });

  it("does not watch the toolbar popup when a popout window was opened", async () => {
    openFido2Popout.mockResolvedValue(10);

    const result = pick().catch((error: unknown) => error);
    await flush();

    expect(fido2ToolbarPopupClosed$).not.toHaveBeenCalled();
    abortController.abort();
    await result;
  });

  it("closes a prompt that finished opening after the session was aborted", async () => {
    let finishOpening: (windowId: undefined) => void = () => {};
    openFido2Popout.mockReturnValue(new Promise((resolve) => (finishOpening = resolve)));

    const result = pick().catch((error: unknown) => error);
    await flush();
    abortController.abort();
    await flush();
    closeFido2Popout.mockClear();
    finishOpening(undefined);
    await result;

    expect(closeFido2Popout).toHaveBeenCalledWith(session.sessionId);
    expect(fido2ToolbarPopupClosed$).not.toHaveBeenCalled();
  });
});
