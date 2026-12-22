import { mock } from "jest-mock-extended";
import { Observable, Subject } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { UserRequestedFallbackAbortReason } from "@bitwarden/common/platform/abstractions/fido2/fido2-client.service.abstraction";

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
  const flush = () => new Promise(process.nextTick);

  let messages$: Subject<BrowserFido2Message>;
  let toolbarPopupClosed$: Subject<void>;
  let abortController: AbortController;
  let session: BrowserFido2UserInterfaceSession;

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

    session = (await new BrowserFido2UserInterfaceService(mock<AuthService>()).newSession(
      true,
      tab,
      abortController,
    )) as BrowserFido2UserInterfaceSession;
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
