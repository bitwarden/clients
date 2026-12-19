import { mock } from "jest-mock-extended";
import { firstValueFrom, Subject } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";

import { BrowserApi } from "../../../platform/browser/browser-api";
import BrowserPopupUtils from "../../../platform/browser/browser-popup-utils";
import { flushPromises } from "../../spec/testing-utils";

import {
  BrowserFido2Message,
  BrowserFido2MessageTypes,
  BrowserFido2ParentWindowReference,
  BrowserFido2UserInterfaceSession,
} from "./browser-fido2-user-interface.service";

describe("BrowserFido2UserInterfaceSession", () => {
  const tab = mock<BrowserFido2ParentWindowReference>({ id: 1, windowId: 2, active: true });
  const popout = mock<chrome.windows.Window>({ id: 3 });
  const authService = mock<AuthService>();
  let messages: Subject<BrowserFido2Message>;
  let session: BrowserFido2UserInterfaceSession;

  beforeEach(async () => {
    messages = new Subject();
    jest.spyOn(BrowserApi, "messageListener$").mockReturnValue(messages);
    jest.spyOn(BrowserApi, "tabSendMessageData").mockResolvedValue();
    jest.spyOn(BrowserPopupUtils, "openPopout").mockResolvedValue(popout);
    jest.spyOn(BrowserPopupUtils, "closeSingleActionPopout").mockResolvedValue();
    jest.replaceProperty(BrowserApi, "isChromeApi", true);
    jest.replaceProperty(BrowserApi, "isFirefox", false);
    jest
      .spyOn(BrowserApi, "getPlatformInfo")
      .mockResolvedValue(mock<chrome.runtime.PlatformInfo>({ os: "mac" }));
    jest
      .spyOn(BrowserApi, "getWindowById")
      .mockResolvedValue(
        mock<chrome.windows.Window>({ id: tab.windowId, focused: true, tabs: [tab] }),
      );
    jest.spyOn(BrowserApi, "focusWindow").mockResolvedValue();
    session = await BrowserFido2UserInterfaceSession.create(authService, true, tab);
  });

  afterEach(async () => {
    await session.close();
    jest.restoreAllMocks();
  });

  async function pickCredential() {
    const result = session.pickCredential({ cipherIds: ["id"], userVerification: true });
    await flushPromises();
    expect(BrowserApi.focusWindow).not.toHaveBeenCalled();
    messages.next({ type: BrowserFido2MessageTypes.ConnectResponse, sessionId: session.sessionId });
    await flushPromises();
    messages.next({
      type: BrowserFido2MessageTypes.PickCredentialResponse,
      sessionId: session.sessionId,
      cipherId: "id",
      userVerified: true,
    });
    await expect(result).resolves.toEqual({ cipherId: "id", userVerified: true });
  }

  it("raises the connected passkey popout once if the requesting tab still has focus", async () => {
    await pickCredential();

    expect(BrowserApi.getWindowById).toHaveBeenCalledWith(tab.windowId);
    expect(BrowserApi.focusWindow).toHaveBeenCalledTimes(1);
    expect(BrowserApi.focusWindow).toHaveBeenCalledWith(popout.id);
  });

  it("raises a locked vault before the passkey UI can connect, without refocusing after unlock", async () => {
    authService.getAuthStatus.mockResolvedValueOnce(AuthenticationStatus.Locked);
    const unlock = session.ensureUnlockedVault();
    await flushPromises();
    expect(BrowserApi.focusWindow).toHaveBeenCalledWith(popout.id);

    messages.next({ type: BrowserFido2MessageTypes.ConnectResponse, sessionId: session.sessionId });
    await unlock;
    await flushPromises();
    expect(BrowserApi.focusWindow).toHaveBeenCalledTimes(1);
  });

  it("does not block approval or refocus a session closed during the window lookup", async () => {
    const sender = new Subject<chrome.windows.Window>();
    jest.spyOn(BrowserApi, "getWindowById").mockReturnValue(firstValueFrom(sender));

    await pickCredential();
    await session.close();
    sender.next(mock<chrome.windows.Window>({ focused: true, tabs: [tab] }));
    await flushPromises();

    expect(BrowserApi.focusWindow).not.toHaveBeenCalled();
  });

  it.each([
    { focused: false, activeTabId: 1 },
    { focused: true, activeTabId: 4 },
  ])(
    "leaves focus alone when the sender is no longer in front (%o)",
    async ({ focused, activeTabId }) => {
      jest.spyOn(BrowserApi, "getWindowById").mockResolvedValue(
        mock<chrome.windows.Window>({
          focused,
          tabs: [mock<chrome.tabs.Tab>({ id: activeTabId, active: true })],
        }),
      );

      await pickCredential();

      expect(BrowserApi.focusWindow).not.toHaveBeenCalled();
    },
  );

  it.each([
    { os: "win", isChromeApi: true, isFirefox: false },
    { os: "mac", isChromeApi: true, isFirefox: true },
    { os: "mac", isChromeApi: false, isFirefox: false },
  ] as const)(
    "skips the focus check outside Chromium on macOS (%o)",
    async ({ os, isChromeApi, isFirefox }) => {
      jest.replaceProperty(BrowserApi, "isChromeApi", isChromeApi);
      jest.replaceProperty(BrowserApi, "isFirefox", isFirefox);
      jest
        .spyOn(BrowserApi, "getPlatformInfo")
        .mockResolvedValue(mock<chrome.runtime.PlatformInfo>({ os }));

      await pickCredential();

      expect(BrowserApi.getWindowById).not.toHaveBeenCalled();
      expect(BrowserApi.focusWindow).not.toHaveBeenCalled();
    },
  );

  it("allows approval to continue if the browser refuses to focus the window", async () => {
    jest.spyOn(BrowserApi, "focusWindow").mockRejectedValue(new Error("Window closed"));

    await pickCredential();

    expect(BrowserApi.focusWindow).toHaveBeenCalledTimes(1);
  });
});
