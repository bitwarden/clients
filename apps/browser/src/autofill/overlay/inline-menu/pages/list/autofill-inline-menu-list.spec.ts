import { mock } from "jest-mock-extended";
import { nothing, render } from "lit";

import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { CipherType } from "@bitwarden/common/vault/enums";

import { BrowserApi } from "../../../../../platform/browser/browser-api";
import { InlineMenuCipherData } from "../../../../background/abstractions/overlay.background";
import { ActionButton } from "../../../../content/components/buttons/action-button";
import {
  InlineMenuCipherList,
  InlineMenuPasswordGenerator,
  InlineMenuPrompt,
} from "../../../../content/components/inline-menu";
import {
  createAutofillOverlayCipherDataMock,
  createInitAutofillInlineMenuListMessageMock,
} from "../../../../spec/autofill-mocks";
import { flushPromises, postWindowMessage } from "../../../../spec/testing-utils";
import { EventSecurity } from "../../../../utils/event-security";

import { AutofillInlineMenuList } from "./autofill-inline-menu-list";

jest.mock("lit", () => ({ render: jest.fn(), nothing: Symbol("nothing") }));
jest.mock("@emotion/css", () => ({ css: jest.fn(() => "") }));
jest.mock("../../../../content/components/inline-menu", () => ({
  InlineMenuContainer: jest.fn(({ children }) => children),
  InlineMenuPrompt: jest.fn(() => "prompt"),
  InlineMenuCipherList: jest.fn(() => "cipher-list"),
  InlineMenuPasswordGenerator: jest.fn(() => "password-generator"),
}));
jest.mock("../../../../content/components/buttons/action-button", () => ({
  ActionButton: jest.fn(() => "action-button"),
}));
jest.mock("../../../../content/components/icons", () => ({
  Lock: jest.fn(),
  Plus: jest.fn(),
  ExternalLink: jest.fn(),
  Key: jest.fn(),
  Refresh: jest.fn(),
}));

describe("AutofillInlineMenuList", () => {
  const generatedPassword = "generatedPassword!1";
  globalThis.customElements.define("autofill-inline-menu-list", AutofillInlineMenuList);
  global.ResizeObserver = jest.fn().mockImplementation(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect: jest.fn(),
  }));

  let autofillInlineMenuList: AutofillInlineMenuList | null;
  const portKey: string = "inlineMenuListPortKey";
  const expectedOrigin = BrowserApi.getRuntimeURL("")?.slice(0, -1) || "chrome-extension://id";
  const events: { eventName: any; callback: any }[] = [];

  beforeEach(() => {
    jest.spyOn(EventSecurity, "isEventTrusted").mockReturnValue(true);
    const oldEv = globalThis.addEventListener;
    globalThis.addEventListener = (eventName: any, callback: any) => {
      events.push({ eventName, callback });
      oldEv.call(globalThis, eventName, callback);
    };
    document.body.innerHTML = `<autofill-inline-menu-list></autofill-inline-menu-list>`;
    autofillInlineMenuList = document.querySelector("autofill-inline-menu-list");
    jest.spyOn(globalThis.document, "createElement");
    jest.spyOn(globalThis.parent, "postMessage");
  });

  afterEach(() => {
    jest.clearAllMocks();
    events.forEach(({ eventName, callback }) => {
      globalThis.removeEventListener(eventName, callback);
    });
  });

  describe("initAutofillInlineMenuList", () => {
    it("adds the no-animations class to the container when showAnimations is false", async () => {
      postWindowMessage(
        createInitAutofillInlineMenuListMessageMock({
          authStatus: AuthenticationStatus.Unlocked,
          ciphers: [],
          portKey,
          showAnimations: false,
        }),
      );
      await flushPromises();

      const container = autofillInlineMenuList["inlineMenuListContainer"];
      expect(container.classList.contains("no-animations")).toBe(true);
    });

    it("stores useLitComponents from the init message when enabled", async () => {
      postWindowMessage(
        createInitAutofillInlineMenuListMessageMock({
          authStatus: AuthenticationStatus.Unlocked,
          ciphers: [],
          portKey,
          useLitComponents: true,
        }),
      );
      await flushPromises();

      expect(autofillInlineMenuList["useLitComponents"]).toBe(true);
    });

    it("defaults useLitComponents to false when omitted from the init message", async () => {
      postWindowMessage(
        createInitAutofillInlineMenuListMessageMock({
          authStatus: AuthenticationStatus.Unlocked,
          ciphers: [],
          portKey,
        }),
      );
      await flushPromises();

      expect(autofillInlineMenuList["useLitComponents"]).toBe(false);
    });

    describe("Lit prompt rendering when useLitComponents is enabled", () => {
      it("renders the Lit locked prompt", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Locked,
            ciphers: [],
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        expect(InlineMenuPrompt).toHaveBeenCalledWith(
          expect.objectContaining({
            dataTestId: "inline-menu-locked-state",
            actionDataTestId: "inline-menu-unlock-button",
          }),
        );
        const [, promptHost] = jest.mocked(render).mock.calls[0];
        expect(promptHost).toBe(
          autofillInlineMenuList["inlineMenuListContainer"].firstElementChild,
        );
      });

      it("allows the user to unlock the vault from the Lit locked prompt", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Locked,
            ciphers: [],
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const { handleAction } = (InlineMenuPrompt as jest.Mock).mock.calls[0][0];
        handleAction(new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          { command: "unlockVault", portKey, token: "test-token" },
          expectedOrigin,
        );
      });

      it("renders the Lit empty-state prompt", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        expect(InlineMenuPrompt).toHaveBeenCalledWith(
          expect.objectContaining({
            dataTestId: "inline-menu-empty-state",
            actionDataTestId: "inline-menu-new-item-button",
          }),
        );
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(".no-items"),
        ).toBeNull();
      });

      it("renders the Lit show all items action with the new item action when the empty list is filtered", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            inlineMenuFilterIsActive: true,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        expect(InlineMenuPrompt).toHaveBeenCalledWith(
          expect.objectContaining({
            actionDataTestId: "inline-menu-new-item-button",
            handleKeyUp: expect.any(Function),
            secondaryAction: expect.objectContaining({
              actionDataTestId: "inline-menu-show-all-items-button",
              handleKeyUp: expect.any(Function),
            }),
          }),
        );
      });

      it("renders the Lit show all items action below a filtered cipher list", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [createAutofillOverlayCipherDataMock(1)],
            inlineMenuFilterIsActive: true,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        expect(InlineMenuCipherList).toHaveBeenCalledWith(
          expect.objectContaining({
            onListEdgeReached: expect.any(Function),
            newItem: expect.objectContaining({
              actionDataTestId: "inline-menu-show-all-items-button",
              handleKeyUp: expect.any(Function),
            }),
          }),
        );
      });

      it("allows the user to add a vault item from the Lit empty-state prompt", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const { handleAction } = (InlineMenuPrompt as jest.Mock).mock.calls[0][0];
        handleAction(new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          {
            command: "addNewVaultItem",
            portKey,
            addNewCipherType: CipherType.Login,
            token: "test-token",
          },
          expectedOrigin,
        );
      });

      it("keeps the legacy empty-state DOM when useLitComponents is false", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            portKey,
            useLitComponents: false,
          }),
        );
        await flushPromises();

        expect(InlineMenuPrompt).not.toHaveBeenCalled();
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(".no-items"),
        ).not.toBeNull();
      });

      it("renders the Lit save-login prompt", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            portKey,
            useLitComponents: true,
            showSaveLoginMenu: true,
          }),
        );
        await flushPromises();

        expect(InlineMenuPrompt).toHaveBeenCalledWith(
          expect.objectContaining({
            dataTestId: "inline-menu-save-login",
            actionDataTestId: "inline-menu-save-login-button",
            handleKeyUp: expect.any(Function),
          }),
        );
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(".save-login"),
        ).toBeNull();
      });

      it("refocuses the Lit save-login button on ArrowDown", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            portKey,
            useLitComponents: true,
            showSaveLoginMenu: true,
          }),
        );
        await flushPromises();

        const { handleKeyUp } = (InlineMenuPrompt as jest.Mock).mock.calls[0][0];
        const target = document.createElement("button");
        const focusSpy = jest.spyOn(target, "focus");
        const event = new KeyboardEvent("keyup", { code: "ArrowDown" });
        Object.defineProperty(event, "target", { value: target });

        handleKeyUp(event);

        expect(focusSpy).toHaveBeenCalled();
      });

      it("keeps the legacy locked DOM when useLitComponents is false", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Locked,
            ciphers: [],
            portKey,
            useLitComponents: false,
          }),
        );
        await flushPromises();

        expect(InlineMenuPrompt).not.toHaveBeenCalled();
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector("#unlock-button"),
        ).not.toBeNull();
      });
    });

    describe("Lit cipher list rendering when useLitComponents is enabled", () => {
      it("renders the Lit cipher list instead of the legacy list DOM", async () => {
        const ciphers = [createAutofillOverlayCipherDataMock(1)];
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
            showPasskeysLabels: true,
          }),
        );
        await flushPromises();

        expect(InlineMenuCipherList).toHaveBeenCalledWith(
          expect.objectContaining({
            ciphers,
            showPasskeysLabels: true,
            handleFillCipher: expect.any(Function),
            handleViewCipher: expect.any(Function),
            onTotpPeriodElapsed: expect.any(Function),
          }),
        );
        const [, listHost] = jest.mocked(render).mock.calls[0];
        expect(listHost).toBe(autofillInlineMenuList["inlineMenuListContainer"].firstElementChild);
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(
            ".inline-menu-list-actions",
          ),
        ).toBeNull();
      });

      it("renders the Lit new item action when account creation is enabled", async () => {
        const ciphers = [createAutofillOverlayCipherDataMock(1)];
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
            showInlineMenuAccountCreation: true,
          }),
        );
        await flushPromises();

        expect(InlineMenuCipherList).toHaveBeenCalledWith(
          expect.objectContaining({
            newItem: expect.objectContaining({
              actionDataTestId: "inline-menu-new-item-button",
            }),
          }),
        );
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector("#new-item-button"),
        ).toBeNull();
      });

      it("adds a vault item from the Lit cipher list new item action", async () => {
        const ciphers = [createAutofillOverlayCipherDataMock(1)];
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
            showInlineMenuAccountCreation: true,
          }),
        );
        await flushPromises();

        const { newItem } = (InlineMenuCipherList as jest.Mock).mock.calls[0][0];
        newItem.handleAction(new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          {
            command: "addNewVaultItem",
            portKey,
            addNewCipherType: CipherType.Login,
            token: "test-token",
          },
          expectedOrigin,
        );
      });

      it("fills a cipher from the Lit cipher list", async () => {
        const ciphers = [createAutofillOverlayCipherDataMock(1)];
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const { handleFillCipher } = (InlineMenuCipherList as jest.Mock).mock.calls[0][0];
        handleFillCipher(ciphers[0], new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          {
            command: "fillAutofillInlineMenuCipher",
            inlineMenuCipherId: "1",
            usePasskey: false,
            portKey,
            token: "test-token",
          },
          expectedOrigin,
        );
      });

      it("renders the Lit action button loader when a passkey cipher is filled", async () => {
        const ciphers = [
          createAutofillOverlayCipherDataMock(1, {
            login: {
              username: "username1",
              passkey: {
                rpName: "https://example.com",
                userName: "username1",
              },
            },
          }),
        ];
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const { handleFillCipher } = (InlineMenuCipherList as jest.Mock).mock.calls[0][0];
        handleFillCipher(ciphers[0], new Event("click"));

        expect(ActionButton).toHaveBeenCalledWith(
          expect.objectContaining({
            isLoading: true,
          }),
        );
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(
            ".passkey-authenticating-loader",
          ),
        ).toBeNull();
      });

      it("renders the Lit loader when a cipher fetched on fill is filled", async () => {
        const ciphers = [createAutofillOverlayCipherDataMock(1, { fetchedOnFill: true })];
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const { handleFillCipher } = (InlineMenuCipherList as jest.Mock).mock.calls[0][0];
        handleFillCipher(ciphers[0], new Event("click"));

        expect(ActionButton).toHaveBeenCalledWith(
          expect.objectContaining({
            isLoading: true,
            dataTestId: "inline-menu-cipher-loading-button",
          }),
        );
      });

      it("views a cipher from the Lit cipher list", async () => {
        const ciphers = [createAutofillOverlayCipherDataMock(1)];
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const { handleViewCipher } = (InlineMenuCipherList as jest.Mock).mock.calls[0][0];
        handleViewCipher(ciphers[0], new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          {
            command: "viewSelectedCipher",
            inlineMenuCipherId: "1",
            portKey,
            token: "test-token",
          },
          expectedOrigin,
        );
      });

      it("refreshes overlay ciphers when a Lit TOTP period elapses", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [createAutofillOverlayCipherDataMock(1)],
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const { onTotpPeriodElapsed } = (InlineMenuCipherList as jest.Mock).mock.calls[0][0];
        onTotpPeriodElapsed();

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          { command: "refreshOverlayCiphers", portKey, token: "test-token" },
          expectedOrigin,
        );
      });

      it("does not duplicate cipher lists on updates when Lit is enabled", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [createAutofillOverlayCipherDataMock(1)],
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();
        const [, initialHost] = jest.mocked(render).mock.calls[0];
        jest.mocked(InlineMenuCipherList).mockClear();
        jest.mocked(render).mockClear();

        postWindowMessage({
          command: "updateAutofillInlineMenuListCiphers",
          ciphers: [createAutofillOverlayCipherDataMock(2)],
          token: "test-token",
        });
        await flushPromises();

        expect(InlineMenuCipherList).toHaveBeenCalledTimes(1);
        expect(render).toHaveBeenCalledTimes(2);
        expect(render).toHaveBeenNthCalledWith(1, nothing, initialHost);
        expect(render).toHaveBeenNthCalledWith(2, "cipher-list", initialHost);
        expect(autofillInlineMenuList["inlineMenuListContainer"].firstElementChild).toBe(
          initialHost,
        );
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll("ul").length,
        ).toBe(0);
      });

      it("renders only the first page of Lit ciphers", async () => {
        const ciphers = Array.from({ length: 8 }, (_, index) =>
          createAutofillOverlayCipherDataMock(index + 1),
        );
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        expect(InlineMenuCipherList).toHaveBeenCalledWith(
          expect.objectContaining({
            ciphers: ciphers.slice(0, 6),
          }),
        );
        expect(autofillInlineMenuList["currentCipherIndex"]).toBe(6);
      });

      it("loads more Lit ciphers when the user scrolls near the bottom", async () => {
        jest.useFakeTimers();
        const ciphers = Array.from({ length: 8 }, (_, index) =>
          createAutofillOverlayCipherDataMock(index + 1),
        );
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const scrollEl = document.createElement("div");
        scrollEl.setAttribute("data-cipher-list-scroll", "");
        Object.defineProperty(scrollEl, "offsetHeight", { value: 100 });
        Object.defineProperty(scrollEl, "scrollHeight", { value: 500 });
        scrollEl.scrollTop = 400;
        autofillInlineMenuList["litHost"].appendChild(scrollEl);
        autofillInlineMenuList["setupLitCipherListScrollListeners"]();
        jest.mocked(InlineMenuCipherList).mockClear();

        scrollEl.dispatchEvent(new Event("scroll"));
        jest.runAllTimers();

        expect(InlineMenuCipherList).toHaveBeenCalledWith(
          expect.objectContaining({
            ciphers,
          }),
        );
        expect(autofillInlineMenuList["currentCipherIndex"]).toBe(8);
        jest.useRealTimers();
      });

      it("debounces the Lit cipher list scroll handler", async () => {
        jest.useFakeTimers();
        const ciphers = Array.from({ length: 8 }, (_, index) =>
          createAutofillOverlayCipherDataMock(index + 1),
        );
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const scrollEl = document.createElement("div");
        scrollEl.setAttribute("data-cipher-list-scroll", "");
        Object.defineProperty(scrollEl, "offsetHeight", { value: 100 });
        Object.defineProperty(scrollEl, "scrollHeight", { value: 500 });
        scrollEl.scrollTop = 400;
        autofillInlineMenuList["litHost"].appendChild(scrollEl);
        autofillInlineMenuList["setupLitCipherListScrollListeners"]();
        autofillInlineMenuList["cipherListScrollDebounceTimeout"] = setTimeout(jest.fn, 0);
        const handleDebouncedLitScrollEventSpy = jest.spyOn(
          autofillInlineMenuList as any,
          "handleDebouncedLitScrollEvent",
        );

        scrollEl.dispatchEvent(new Event("scroll"));
        jest.advanceTimersByTime(100);
        scrollEl.dispatchEvent(new Event("scroll"));
        jest.advanceTimersByTime(100);
        scrollEl.dispatchEvent(new Event("scroll"));
        jest.advanceTimersByTime(400);

        expect(handleDebouncedLitScrollEventSpy).toHaveBeenCalledTimes(1);
        jest.useRealTimers();
      });

      it("keeps the legacy cipher list DOM when useLitComponents is false", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [createAutofillOverlayCipherDataMock(1)],
            portKey,
            useLitComponents: false,
          }),
        );
        await flushPromises();

        expect(InlineMenuCipherList).not.toHaveBeenCalled();
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(
            ".inline-menu-list-actions",
          ),
        ).not.toBeNull();
      });
    });

    describe("Lit password generator rendering when useLitComponents is enabled", () => {
      it("renders the Lit password generator instead of the legacy DOM", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            generatedPassword,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        expect(InlineMenuPasswordGenerator).toHaveBeenCalledWith(
          expect.objectContaining({
            password: generatedPassword,
            handleFillPassword: expect.any(Function),
            handleRefreshPassword: expect.any(Function),
          }),
        );
        const [, listHost] = jest.mocked(render).mock.calls[0];
        expect(listHost).toBe(autofillInlineMenuList["inlineMenuListContainer"].firstElementChild);
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(
            ".password-generator-container",
          ),
        ).toBeNull();
      });

      it("fills the generated password from the Lit password generator", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            generatedPassword,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const { handleFillPassword } = (InlineMenuPasswordGenerator as jest.Mock).mock.calls[0][0];
        handleFillPassword(new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          { command: "fillGeneratedPassword", portKey, token: "test-token" },
          expectedOrigin,
        );
      });

      it("refreshes the generated password from the Lit password generator", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            generatedPassword,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();

        const { handleRefreshPassword } = (InlineMenuPasswordGenerator as jest.Mock).mock
          .calls[0][0];
        handleRefreshPassword(new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          { command: "refreshGeneratedPassword", portKey, token: "test-token" },
          expectedOrigin,
        );
      });

      it("re-renders the Lit password generator when the password is updated", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            generatedPassword,
            portKey,
            useLitComponents: true,
          }),
        );
        await flushPromises();
        jest.mocked(InlineMenuPasswordGenerator).mockClear();
        jest.mocked(render).mockClear();

        const updatedPassword = "updatedPassword!2";
        postWindowMessage({
          command: "updateAutofillInlineMenuGeneratedPassword",
          generatedPassword: updatedPassword,
          token: "test-token",
        });
        await flushPromises();

        expect(InlineMenuPasswordGenerator).toHaveBeenCalledWith(
          expect.objectContaining({ password: updatedPassword }),
        );
        expect(render).toHaveBeenCalledWith("password-generator", expect.any(HTMLElement));
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(
            ".password-generator-container",
          ),
        ).toBeNull();
      });

      it("keeps the legacy password generator DOM when useLitComponents is false", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            generatedPassword,
            portKey,
            useLitComponents: false,
          }),
        );
        await flushPromises();

        expect(InlineMenuPasswordGenerator).not.toHaveBeenCalled();
        expect(autofillInlineMenuList["passwordGeneratorContainer"]).not.toBeNull();
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(
            ".password-generator-container",
          ),
        ).not.toBeNull();
      });
    });

    describe("the locked inline menu for an unauthenticated user", () => {
      beforeEach(() => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Locked,
            cipherList: [],
            portKey,
          }),
        );
      });

      it("creates the views for the locked inline menu", () => {
        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
      });

      it("allows the user to unlock the vault", () => {
        const unlockButton =
          autofillInlineMenuList["inlineMenuListContainer"].querySelector("#unlock-button");

        unlockButton.dispatchEvent(new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          { command: "unlockVault", portKey, token: "test-token" },
          expectedOrigin,
        );
      });
    });

    describe("the inline menu with an empty list of ciphers", () => {
      beforeEach(() => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            portKey,
          }),
        );
      });

      it("creates the views for the no results inline menu that should be filled by a login cipher", () => {
        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
      });

      it("creates the views for the no results inline menu that should be filled by a card cipher", () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            inlineMenuFillType: CipherType.Card,
            portKey,
          }),
        );

        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
      });

      it("creates the views for the no results inline menu that should be filled by an identity cipher", () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            inlineMenuFillType: CipherType.Identity,
            portKey,
          }),
        );

        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
      });

      it("creates the views for the no results inline menu that does not have a fill by cipher type", () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Unlocked,
            ciphers: [],
            inlineMenuFillType: undefined,
            portKey,
          }),
        );

        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
      });

      it("allows the user to add a vault item", () => {
        const addVaultItemButton =
          autofillInlineMenuList["inlineMenuListContainer"].querySelector("#new-item-button");

        addVaultItemButton.dispatchEvent(new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          {
            command: "addNewVaultItem",
            portKey,
            addNewCipherType: CipherType.Login,
            token: "test-token",
          },
          expectedOrigin,
        );
      });
    });

    describe("the show all items button for a filtered list", () => {
      const getShowAllItemsButton = () =>
        autofillInlineMenuList["inlineMenuListContainer"].querySelector("#show-all-items-button");

      beforeEach(() => {
        postWindowMessage(createInitAutofillInlineMenuListMessageMock());
      });

      it("does not render the button when the list is not filtered", async () => {
        postWindowMessage({
          command: "updateAutofillInlineMenuListCiphers",
          ciphers: [createAutofillOverlayCipherDataMock(1)],
          token: "test-token",
        });
        await flushPromises();

        expect(getShowAllItemsButton()).toBeNull();
      });

      it("renders the button when the list is filtered, including when nothing matches", async () => {
        postWindowMessage({
          command: "updateAutofillInlineMenuListCiphers",
          ciphers: [createAutofillOverlayCipherDataMock(1)],
          inlineMenuFilterIsActive: true,
          token: "test-token",
        });
        await flushPromises();
        expect(getShowAllItemsButton()).not.toBeNull();

        postWindowMessage({
          command: "updateAutofillInlineMenuListCiphers",
          ciphers: [],
          inlineMenuFilterIsActive: true,
          token: "test-token",
        });
        await flushPromises();
        expect(getShowAllItemsButton()).not.toBeNull();
        expect(
          autofillInlineMenuList["inlineMenuListContainer"].querySelector("#new-item-button"),
        ).not.toBeNull();
      });

      describe("keyboard navigation when the filter matches nothing", () => {
        beforeEach(async () => {
          postWindowMessage(
            createInitAutofillInlineMenuListMessageMock({
              ciphers: [],
              inlineMenuFilterIsActive: true,
              portKey,
            }),
          );
          await flushPromises();
        });

        it("moves focus from the new item button to the button on ArrowDown and ArrowUp", () => {
          const newItemButton = autofillInlineMenuList["inlineMenuListContainer"].querySelector(
            "#new-item-button",
          ) as HTMLElement;
          const showAllItemsButton = getShowAllItemsButton() as HTMLElement;
          jest.spyOn(showAllItemsButton, "focus");

          newItemButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));
          newItemButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

          expect(showAllItemsButton.focus).toHaveBeenCalledTimes(2);
        });

        it("moves focus from the button to the new item button on ArrowDown and ArrowUp", () => {
          const newItemButton = autofillInlineMenuList["inlineMenuListContainer"].querySelector(
            "#new-item-button",
          ) as HTMLElement;
          const showAllItemsButton = getShowAllItemsButton() as HTMLElement;
          jest.spyOn(newItemButton, "focus");

          showAllItemsButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));
          showAllItemsButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

          expect(newItemButton.focus).toHaveBeenCalledTimes(2);
        });
      });

      describe("keyboard navigation", () => {
        let fillCipherElements: NodeListOf<HTMLElement>;

        beforeEach(async () => {
          postWindowMessage(
            createInitAutofillInlineMenuListMessageMock({
              inlineMenuFilterIsActive: true,
              portKey,
            }),
          );
          await flushPromises();
          fillCipherElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll<HTMLElement>(
              ".fill-cipher-button",
            );
        });

        it("focuses the button when ArrowDown is pressed on the last cipher", () => {
          const showAllItemsButton = getShowAllItemsButton() as HTMLElement;
          jest.spyOn(showAllItemsButton, "focus");

          fillCipherElements[fillCipherElements.length - 1].dispatchEvent(
            new KeyboardEvent("keyup", { code: "ArrowDown" }),
          );

          expect(showAllItemsButton.focus).toHaveBeenCalled();
        });

        it("focuses the button when ArrowUp is pressed on the first cipher", () => {
          const showAllItemsButton = getShowAllItemsButton() as HTMLElement;
          jest.spyOn(showAllItemsButton, "focus");

          fillCipherElements[0].dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

          expect(showAllItemsButton.focus).toHaveBeenCalled();
        });

        it("moves focus to the first cipher on ArrowDown and the last cipher on ArrowUp", () => {
          const showAllItemsButton = getShowAllItemsButton() as HTMLElement;
          jest.spyOn(fillCipherElements[0], "focus");
          jest.spyOn(fillCipherElements[fillCipherElements.length - 1], "focus");

          showAllItemsButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));
          showAllItemsButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

          expect(fillCipherElements[0].focus).toHaveBeenCalled();
          expect(fillCipherElements[fillCipherElements.length - 1].focus).toHaveBeenCalled();
        });
      });

      it("asks the background to show all items when clicked", async () => {
        postWindowMessage({
          command: "updateAutofillInlineMenuListCiphers",
          ciphers: [createAutofillOverlayCipherDataMock(1)],
          inlineMenuFilterIsActive: true,
          token: "test-token",
        });
        await flushPromises();

        getShowAllItemsButton().dispatchEvent(new Event("click"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          expect.objectContaining({ command: "showAllInlineMenuItems", token: "test-token" }),
          expectedOrigin,
        );
      });
    });

    describe("the list of ciphers for an authenticated user", () => {
      beforeEach(() => {
        postWindowMessage(createInitAutofillInlineMenuListMessageMock());
      });

      it("creates the view for a list of login ciphers", () => {
        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
      });

      it("creates the view for a totp field", async () => {
        jest.spyOn(Date, "now").mockReturnValue(13000);

        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            inlineMenuFillType: CipherType.Login,
            ciphers: [
              createAutofillOverlayCipherDataMock(1, {
                type: CipherType.Login,
                login: {
                  totp: "123456",
                  totpField: true,
                },
              }),
            ],
          }),
        );

        await flushPromises();

        const cipherSubtitleElement = autofillInlineMenuList[
          "inlineMenuListContainer"
        ].querySelector('[data-testid="totp-code"]');

        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
        expect(cipherSubtitleElement).not.toBeNull();
        expect(cipherSubtitleElement.textContent).toBe("123 456");
      });

      it("renders correctly when there are multiple TOTP elements with username displayed", async () => {
        jest.spyOn(Date, "now").mockReturnValue(13000);

        const totpCipher1 = createAutofillOverlayCipherDataMock(1, {
          type: CipherType.Login,
          login: {
            totp: "123456",
            totpField: true,
            username: "user1",
          },
        });

        const totpCipher2 = createAutofillOverlayCipherDataMock(2, {
          type: CipherType.Login,
          login: {
            totp: "654321",
            totpField: true,
            username: "user2",
          },
        });

        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            inlineMenuFillType: CipherType.Login,
            ciphers: [totpCipher1, totpCipher2],
          }),
        );

        await flushPromises();
        const checkSubtitleElement = (username: string) => {
          const subtitleElement = autofillInlineMenuList["inlineMenuListContainer"].querySelector(
            `span.cipher-subtitle[title="${username}"]`,
          );
          expect(subtitleElement).not.toBeNull();
          expect(subtitleElement.textContent).toBe(username);
        };

        checkSubtitleElement("user1");
        checkSubtitleElement("user2");

        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
      });

      it("creates the views for a list of card ciphers", () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            inlineMenuFillType: CipherType.Card,
            ciphers: [
              createAutofillOverlayCipherDataMock(1, {
                type: CipherType.Card,
                card: "Visa, *4234",
                login: null,
                icon: {
                  imageEnabled: true,
                  icon: "bw-id-card card-visa",
                },
              }),
              createAutofillOverlayCipherDataMock(1, {
                type: CipherType.Card,
                card: "*2234",
                login: null,
                icon: {
                  imageEnabled: true,
                  icon: "bw-id-card card-visa",
                },
              }),
            ],
          }),
        );

        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
      });

      it("creates the views for a list of identity ciphers", () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            inlineMenuFillType: CipherType.Card,
            ciphers: [
              createAutofillOverlayCipherDataMock(1, {
                type: CipherType.Identity,
                identity: { fullName: "firstName lastName" },
                login: null,
                icon: {
                  imageEnabled: true,
                  icon: "bwi-id-card",
                },
              }),
            ],
          }),
        );

        expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
      });

      it("loads ciphers on scroll one page at a time", () => {
        jest.useFakeTimers();
        autofillInlineMenuList["ciphersList"].scrollTop = 10;
        const originalListOfElements =
          autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(".cipher-container");

        autofillInlineMenuList["ciphersList"].dispatchEvent(new Event("scroll"));
        jest.runAllTimers();

        const updatedListOfElements =
          autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(".cipher-container");

        expect(originalListOfElements.length).toBe(6);
        expect(updatedListOfElements.length).toBe(8);
      });

      it("debounces the ciphers scroll handler", () => {
        jest.useFakeTimers();
        autofillInlineMenuList["ciphersList"].scrollTop = 10;
        autofillInlineMenuList["cipherListScrollDebounceTimeout"] = setTimeout(jest.fn, 0);
        const handleDebouncedScrollEventSpy = jest.spyOn(
          autofillInlineMenuList as any,
          "handleDebouncedScrollEvent",
        );

        autofillInlineMenuList["ciphersList"].dispatchEvent(new Event("scroll"));
        jest.advanceTimersByTime(100);
        autofillInlineMenuList["ciphersList"].dispatchEvent(new Event("scroll"));
        jest.advanceTimersByTime(100);
        autofillInlineMenuList["ciphersList"].dispatchEvent(new Event("scroll"));
        jest.advanceTimersByTime(400);

        expect(handleDebouncedScrollEventSpy).toHaveBeenCalledTimes(1);
      });

      describe("fill cipher button event listeners", () => {
        beforeEach(() => {
          postWindowMessage(createInitAutofillInlineMenuListMessageMock({ portKey }));
          jest.spyOn(autofillInlineMenuList as any, "isListHovered").mockReturnValue(true);
        });

        describe("filling a cipher", () => {
          it("allows the user to fill a cipher on click", () => {
            const fillCipherButton =
              autofillInlineMenuList["inlineMenuListContainer"].querySelector(
                ".fill-cipher-button",
              );

            fillCipherButton.dispatchEvent(new Event("click"));

            expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
              {
                command: "fillAutofillInlineMenuCipher",
                inlineMenuCipherId: "1",
                usePasskey: false,
                portKey,
                token: "test-token",
              },
              expectedOrigin,
            );
          });

          it("displays an `Authenticating` loader when a passkey cipher is filled", async () => {
            postWindowMessage(
              createInitAutofillInlineMenuListMessageMock({
                ciphers: [
                  createAutofillOverlayCipherDataMock(1, {
                    name: "https://example.com",
                    login: {
                      username: "username1",
                      passkey: {
                        rpName: "https://example.com",
                        userName: "username1",
                      },
                    },
                  }),
                ],
                showPasskeysLabels: true,
                portKey,
              }),
            );
            await flushPromises();

            const fillCipherButton =
              autofillInlineMenuList["inlineMenuListContainer"].querySelector(
                ".fill-cipher-button",
              );

            fillCipherButton.dispatchEvent(new Event("click"));

            expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
          });

          it("displays a `Loading` indicator when a cipher fetched on fill is filled", async () => {
            postWindowMessage(
              createInitAutofillInlineMenuListMessageMock({
                ciphers: [createAutofillOverlayCipherDataMock(1, { fetchedOnFill: true })],
                portKey,
              }),
            );
            await flushPromises();

            autofillInlineMenuList["inlineMenuListContainer"]
              .querySelector(".fill-cipher-button")
              .dispatchEvent(new Event("click"));

            const container = autofillInlineMenuList["inlineMenuListContainer"];
            expect(container.querySelector(".cipher-loading-indicator")).not.toBeNull();
            expect(container.querySelector(".fill-cipher-button")).toBeNull();
            expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
              expect.objectContaining({
                command: "fillAutofillInlineMenuCipher",
                inlineMenuCipherId: "1",
                usePasskey: false,
              }),
              expectedOrigin,
            );
          });

          it("replaces the `Loading` indicator with the ciphers the background sends", async () => {
            postWindowMessage(
              createInitAutofillInlineMenuListMessageMock({
                ciphers: [createAutofillOverlayCipherDataMock(1, { fetchedOnFill: true })],
                portKey,
              }),
            );
            await flushPromises();
            autofillInlineMenuList["inlineMenuListContainer"]
              .querySelector(".fill-cipher-button")
              .dispatchEvent(new Event("click"));

            postWindowMessage({
              command: "updateAutofillInlineMenuListCiphers",
              ciphers: [createAutofillOverlayCipherDataMock(1, { fetchedOnFill: true })],
              token: "test-token",
            });
            await flushPromises();

            const container = autofillInlineMenuList["inlineMenuListContainer"];
            expect(container.querySelector(".cipher-loading-indicator")).toBeNull();
            expect(container.querySelector(".fill-cipher-button")).not.toBeNull();
          });
        });

        it("allows the user to move keyboard focus to the next cipher element on ArrowDown", () => {
          const fillCipherElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(
              ".fill-cipher-button",
            );
          const firstFillCipherElement = fillCipherElements[0];
          const secondFillCipherElement = fillCipherElements[1];
          jest.spyOn(secondFillCipherElement as HTMLElement, "focus");

          firstFillCipherElement.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));

          expect((secondFillCipherElement as HTMLElement).focus).toHaveBeenCalled();
        });

        it("directs focus to the first item in the cipher list if no cipher is present after the current one when pressing ArrowDown and no new item button exists", () => {
          const fillCipherElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(
              ".fill-cipher-button",
            );
          const lastFillCipherElement = fillCipherElements[fillCipherElements.length - 1];
          const firstFillCipherElement = fillCipherElements[0];
          jest.spyOn(firstFillCipherElement as HTMLElement, "focus");

          lastFillCipherElement.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));

          expect((firstFillCipherElement as HTMLElement).focus).toHaveBeenCalled();
        });

        it("directs focus to the new item button if no cipher is present after the current one when pressing ArrowDown", async () => {
          postWindowMessage(
            createInitAutofillInlineMenuListMessageMock({
              portKey,
              showInlineMenuAccountCreation: true,
            }),
          );
          await flushPromises();
          const fillCipherElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(
              ".fill-cipher-button",
            );
          const lastFillCipherElement = fillCipherElements[fillCipherElements.length - 1];
          jest.spyOn(autofillInlineMenuList["newItemButtonElement"], "focus");

          lastFillCipherElement.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));

          expect(autofillInlineMenuList["newItemButtonElement"].focus).toHaveBeenCalled();
        });

        it("allows the user to move keyboard focus to the previous cipher element on ArrowUp", () => {
          const fillCipherElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(
              ".fill-cipher-button",
            );
          const firstFillCipherElement = fillCipherElements[0];
          const secondFillCipherElement = fillCipherElements[1];
          jest.spyOn(firstFillCipherElement as HTMLElement, "focus");

          secondFillCipherElement.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

          expect((firstFillCipherElement as HTMLElement).focus).toHaveBeenCalled();
        });

        it("directs focus to the last item in the cipher list if no cipher is present before the current one when pressing ArrowUp", () => {
          const fillCipherElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(
              ".fill-cipher-button",
            );
          const firstFillCipherElement = fillCipherElements[0];
          const lastFillCipherElement = fillCipherElements[fillCipherElements.length - 1];
          jest.spyOn(lastFillCipherElement as HTMLElement, "focus");

          firstFillCipherElement.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

          expect((lastFillCipherElement as HTMLElement).focus).toHaveBeenCalled();
        });

        it("directs focus to the new item button if no cipher is present before the current one when pressing ArrowUp", async () => {
          postWindowMessage(
            createInitAutofillInlineMenuListMessageMock({
              portKey,
              showInlineMenuAccountCreation: true,
            }),
          );
          await flushPromises();
          const fillCipherElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(
              ".fill-cipher-button",
            );
          const firstFillCipherElement = fillCipherElements[0];
          jest.spyOn(autofillInlineMenuList["newItemButtonElement"], "focus");

          firstFillCipherElement.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

          expect(autofillInlineMenuList["newItemButtonElement"].focus).toHaveBeenCalled();
        });

        it("allows the user to move keyboard focus to the view cipher button on ArrowRight", () => {
          const cipherContainerElement =
            autofillInlineMenuList["inlineMenuListContainer"].querySelector(".cipher-container");
          const fillCipherElement = cipherContainerElement.querySelector(".fill-cipher-button");
          const viewCipherButton = cipherContainerElement.querySelector(".view-cipher-button");
          jest.spyOn(viewCipherButton as HTMLElement, "focus");

          fillCipherElement.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowRight" }));

          expect((viewCipherButton as HTMLElement).focus).toHaveBeenCalled();
        });

        it("ignores keyup events that do not include ArrowUp, ArrowDown, or ArrowRight", () => {
          const fillCipherElement =
            autofillInlineMenuList["inlineMenuListContainer"].querySelector(".fill-cipher-button");
          jest.spyOn(fillCipherElement as HTMLElement, "focus");

          fillCipherElement.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowLeft" }));

          expect((fillCipherElement as HTMLElement).focus).not.toHaveBeenCalled();
        });
      });

      describe("view cipher button event listeners", () => {
        beforeEach(() => {
          postWindowMessage(createInitAutofillInlineMenuListMessageMock({ portKey }));
        });

        it("allows the user to view a cipher on click", () => {
          const viewCipherButton =
            autofillInlineMenuList["inlineMenuListContainer"].querySelector(".view-cipher-button");

          viewCipherButton.dispatchEvent(new Event("click"));

          expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
            {
              command: "viewSelectedCipher",
              inlineMenuCipherId: "1",
              portKey,
              token: "test-token",
            },
            expectedOrigin,
          );
        });

        it("allows the user to move keyboard focus to the current cipher element on ArrowLeft", () => {
          const cipherContainerElement =
            autofillInlineMenuList["inlineMenuListContainer"].querySelector(".cipher-container");
          const fillCipherButton = cipherContainerElement.querySelector(".fill-cipher-button");
          const viewCipherButton = cipherContainerElement.querySelector(".view-cipher-button");
          jest.spyOn(fillCipherButton as HTMLElement, "focus");

          viewCipherButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowLeft" }));

          expect((fillCipherButton as HTMLElement).focus).toHaveBeenCalled();
        });

        it("allows the user to move keyboard to the next cipher element on ArrowDown", () => {
          const cipherContainerElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(".cipher-container");
          const viewCipherButton = cipherContainerElements[0].querySelector(".view-cipher-button");
          const secondFillCipherButton =
            cipherContainerElements[1].querySelector(".fill-cipher-button");
          jest.spyOn(secondFillCipherButton as HTMLElement, "focus");

          viewCipherButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));

          expect((secondFillCipherButton as HTMLElement).focus).toHaveBeenCalled();
        });

        it("allows the user to move keyboard focus to the previous cipher element on ArrowUp", () => {
          const cipherContainerElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll(".cipher-container");
          const viewCipherButton = cipherContainerElements[1].querySelector(".view-cipher-button");
          const firstFillCipherButton =
            cipherContainerElements[0].querySelector(".fill-cipher-button");
          jest.spyOn(firstFillCipherButton as HTMLElement, "focus");

          viewCipherButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

          expect((firstFillCipherButton as HTMLElement).focus).toHaveBeenCalled();
        });

        it("ignores keyup events that do not include ArrowUp, ArrowDown, or ArrowRight", () => {
          const viewCipherButton =
            autofillInlineMenuList["inlineMenuListContainer"].querySelector(".view-cipher-button");
          jest.spyOn(viewCipherButton as HTMLElement, "focus");

          viewCipherButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowRight" }));

          expect((viewCipherButton as HTMLElement).focus).not.toHaveBeenCalled();
        });
      });

      describe("account creation elements", () => {
        let newVaultItemButtonSpy: HTMLButtonElement;

        beforeEach(async () => {
          postWindowMessage(
            createInitAutofillInlineMenuListMessageMock({
              inlineMenuFillType: CipherType.Login,
              showInlineMenuAccountCreation: true,
              portKey,
              ciphers: [
                createAutofillOverlayCipherDataMock(1, {
                  type: CipherType.Identity,
                  identity: { username: "username", fullName: "firstName lastName" },
                  login: null,
                  icon: {
                    imageEnabled: true,
                    icon: "bwi-id-card",
                  },
                }),
              ],
            }),
          );
          await flushPromises();
          newVaultItemButtonSpy = autofillInlineMenuList["newItemButtonElement"];
        });

        it("creates the inline menu account creation view", async () => {
          expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
          expect(newVaultItemButtonSpy).not.toBeUndefined();
        });

        it("allows for the creation of a new login cipher", () => {
          newVaultItemButtonSpy.dispatchEvent(new Event("click"));

          expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
            {
              command: "addNewVaultItem",
              portKey,
              addNewCipherType: CipherType.Login,
              token: "test-token",
            },
            expectedOrigin,
          );
        });

        describe("keydown events on the add new vault item button", () => {
          it("ignores keydown events that are not ArrowDown or ArrowUp", () => {
            const fillCipherButton =
              autofillInlineMenuList["inlineMenuListContainer"].querySelector(
                ".fill-cipher-button",
              );
            jest.spyOn(fillCipherButton as HTMLElement, "focus");

            newVaultItemButtonSpy.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowRight" }));

            expect((fillCipherButton as HTMLElement).focus).not.toHaveBeenCalled();
          });

          it("focuses the first element of the cipher list when ArrowDown is pressed on the newItem button", () => {
            const fillCipherButton =
              autofillInlineMenuList["inlineMenuListContainer"].querySelector(
                ".fill-cipher-button",
              );
            jest.spyOn(fillCipherButton as HTMLElement, "focus");

            newVaultItemButtonSpy.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));

            expect((fillCipherButton as HTMLElement).focus).toHaveBeenCalled();
          });

          it("focuses the last element of the cipher list when ArrowUp is pressed on the newItem button", () => {
            const fillCipherButton =
              autofillInlineMenuList["inlineMenuListContainer"].querySelector(
                ".fill-cipher-button",
              );
            jest.spyOn(fillCipherButton as HTMLElement, "focus");

            newVaultItemButtonSpy.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

            expect((fillCipherButton as HTMLElement).focus).toHaveBeenCalled();
          });
        });
      });

      describe("creating a list of passkeys", () => {
        let passkeyCipher1: InlineMenuCipherData;
        let passkeyCipher2: InlineMenuCipherData;
        let passkeyCipher3: InlineMenuCipherData;
        let loginCipher1: InlineMenuCipherData;
        let loginCipher2: InlineMenuCipherData;
        let loginCipher3: InlineMenuCipherData;
        let loginCipher4: InlineMenuCipherData;
        const borderClass = "inline-menu-list-heading--bordered";

        beforeEach(() => {
          passkeyCipher1 = createAutofillOverlayCipherDataMock(1, {
            name: "https://example.com",
            login: {
              username: "username1",
              passkey: {
                rpName: "https://example.com",
                userName: "username1",
              },
            },
          });
          passkeyCipher2 = createAutofillOverlayCipherDataMock(2, {
            name: "https://example.com",
            login: {
              username: "",
              passkey: {
                rpName: "https://example.com",
                userName: "username2",
              },
            },
          });
          passkeyCipher3 = createAutofillOverlayCipherDataMock(3, {
            login: {
              username: "username3",
              passkey: {
                rpName: "https://example.com",
                userName: "username3",
              },
            },
          });
          loginCipher1 = createAutofillOverlayCipherDataMock(1, {
            login: {
              username: "username1",
              passkey: null,
            },
          });
          loginCipher2 = createAutofillOverlayCipherDataMock(2, {
            login: {
              username: "username2",
              passkey: null,
            },
          });
          loginCipher3 = createAutofillOverlayCipherDataMock(3, {
            login: {
              username: "username3",
              passkey: null,
            },
          });
          loginCipher4 = createAutofillOverlayCipherDataMock(4, {
            login: {
              username: "username4",
              passkey: null,
            },
          });
          postWindowMessage(
            createInitAutofillInlineMenuListMessageMock({
              ciphers: [
                passkeyCipher1,
                passkeyCipher2,
                passkeyCipher3,
                loginCipher1,
                loginCipher2,
                loginCipher3,
                loginCipher4,
              ],
              showPasskeysLabels: true,
              portKey,
            }),
          );
        });

        it("renders the passkeys list item views", () => {
          expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
        });

        describe("passkeys headings on scroll", () => {
          it("adds a border class to the passkeys and login headings when the user scrolls the cipher list container", () => {
            autofillInlineMenuList["ciphersList"].scrollTop = 300;

            autofillInlineMenuList["ciphersList"].dispatchEvent(new Event("scroll"));

            expect(
              autofillInlineMenuList["passkeysHeadingElement"].classList.contains(borderClass),
            ).toBe(true);
            expect(autofillInlineMenuList["passkeysHeadingElement"].style.position).toBe(
              "relative",
            );
            expect(
              autofillInlineMenuList["loginHeadingElement"].classList.contains(borderClass),
            ).toBe(true);
          });

          it("removes the border class from the passkeys and login headings when the user scrolls the cipher list container to the top", () => {
            jest.useFakeTimers();
            autofillInlineMenuList["ciphersList"].scrollTop = 300;

            autofillInlineMenuList["ciphersList"].dispatchEvent(new Event("scroll"));
            jest.advanceTimersByTime(75);

            autofillInlineMenuList["ciphersList"].scrollTop = -1;
            autofillInlineMenuList["ciphersList"].dispatchEvent(new Event("scroll"));

            expect(
              autofillInlineMenuList["passkeysHeadingElement"].classList.contains(borderClass),
            ).toBe(false);
            expect(autofillInlineMenuList["passkeysHeadingElement"].style.position).toBe("");
            expect(
              autofillInlineMenuList["loginHeadingElement"].classList.contains(borderClass),
            ).toBe(false);
          });

          it("loads each page of ciphers until the list of updated ciphers is exhausted", () => {
            jest.useFakeTimers();
            autofillInlineMenuList["ciphersList"].scrollTop = 10;
            jest.spyOn(autofillInlineMenuList as any, "loadPageOfCiphers");

            autofillInlineMenuList["ciphersList"].dispatchEvent(new Event("scroll"));
            jest.advanceTimersByTime(1000);
            autofillInlineMenuList["ciphersList"].dispatchEvent(new Event("scroll"));
            jest.runAllTimers();

            expect(autofillInlineMenuList["loadPageOfCiphers"]).toHaveBeenCalledTimes(1);
          });
        });

        it("skips the logins heading when the user presses ArrowDown to focus the next list item", () => {
          const cipherContainerElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll("li");
          const viewCipherButton = cipherContainerElements[3].querySelector(".view-cipher-button");
          const fillCipherButton = cipherContainerElements[5].querySelector(".fill-cipher-button");
          jest.spyOn(fillCipherButton as HTMLElement, "focus");

          viewCipherButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));

          expect((fillCipherButton as HTMLElement).focus).toHaveBeenCalled();
        });

        it("skips the passkeys heading when the user presses ArrowDown to focus the first list item", () => {
          const cipherContainerElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll("li");
          const viewCipherButton = cipherContainerElements[7].querySelector(".view-cipher-button");
          const fillCipherButton = cipherContainerElements[1].querySelector(".fill-cipher-button");
          jest.spyOn(fillCipherButton as HTMLElement, "focus");

          viewCipherButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowDown" }));

          expect((fillCipherButton as HTMLElement).focus).toHaveBeenCalled();
        });

        it("skips the logins heading when the user presses ArrowUp to focus the previous list item", () => {
          const cipherContainerElements =
            autofillInlineMenuList["inlineMenuListContainer"].querySelectorAll("li");
          const viewCipherButton = cipherContainerElements[5].querySelector(".view-cipher-button");
          const fillCipherButton = cipherContainerElements[3].querySelector(".fill-cipher-button");
          jest.spyOn(fillCipherButton as HTMLElement, "focus");

          viewCipherButton.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp" }));

          expect((fillCipherButton as HTMLElement).focus).toHaveBeenCalled();
        });
      });
    });

    describe("the password generator view", () => {
      it("creates the views for the password generator", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            generatedPassword,
          }),
        );
        await flushPromises();

        expect(autofillInlineMenuList["passwordGeneratorContainer"]).toMatchSnapshot();
      });

      describe("fill generated password button event listeners", () => {
        beforeEach(async () => {
          postWindowMessage(
            createInitAutofillInlineMenuListMessageMock({ generatedPassword, portKey }),
          );
          await flushPromises();
        });

        it("triggers a fill of the generated password on click", () => {
          const fillGeneratedPasswordButton = autofillInlineMenuList[
            "passwordGeneratorContainer"
          ].querySelector(".fill-generated-password-button");

          fillGeneratedPasswordButton.dispatchEvent(new Event("click"));

          expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
            { command: "fillGeneratedPassword", portKey, token: "test-token" },
            expectedOrigin,
          );
        });

        describe("keyup events on the fill generated password button", () => {
          it("skips acting on keyup events that have the shiftKey pressed in combination", () => {
            const fillGeneratedPasswordButton = autofillInlineMenuList[
              "passwordGeneratorContainer"
            ].querySelector(".fill-generated-password-button");

            fillGeneratedPasswordButton.dispatchEvent(
              new KeyboardEvent("keyup", { code: "Space", shiftKey: true }),
            );

            expect(globalThis.parent.postMessage).not.toHaveBeenCalledWith(
              { command: "fillGeneratedPassword", portKey },
              expectedOrigin,
            );
          });

          it("triggers a fill of the generated password on keyup of the `Space` key", () => {
            const fillGeneratedPasswordButton = autofillInlineMenuList[
              "passwordGeneratorContainer"
            ].querySelector(".fill-generated-password-button");

            fillGeneratedPasswordButton.dispatchEvent(
              new KeyboardEvent("keyup", { code: "Space" }),
            );

            expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
              { command: "fillGeneratedPassword", portKey, token: "test-token" },
              expectedOrigin,
            );
          });

          it("focuses the refresh generated password button on `ArrowRight`", () => {
            const fillGeneratedPasswordButton = autofillInlineMenuList[
              "passwordGeneratorContainer"
            ].querySelector(".fill-generated-password-button");
            const refreshGeneratedPasswordButton = autofillInlineMenuList[
              "passwordGeneratorContainer"
            ].querySelector(".refresh-generated-password-button");
            jest.spyOn(refreshGeneratedPasswordButton as HTMLElement, "focus");

            fillGeneratedPasswordButton.dispatchEvent(
              new KeyboardEvent("keyup", { code: "ArrowRight" }),
            );

            expect((refreshGeneratedPasswordButton as HTMLElement).focus).toHaveBeenCalled();
          });
        });
      });

      describe("refresh generated password button event listeners", () => {
        beforeEach(async () => {
          postWindowMessage(
            createInitAutofillInlineMenuListMessageMock({ generatedPassword, portKey }),
          );
          await flushPromises();
        });

        it("triggers a refresh of the generated password on click", () => {
          const refreshGeneratedPasswordButton = autofillInlineMenuList[
            "passwordGeneratorContainer"
          ].querySelector(".refresh-generated-password-button");

          refreshGeneratedPasswordButton.dispatchEvent(new Event("click"));

          expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
            { command: "refreshGeneratedPassword", portKey, token: "test-token" },
            expectedOrigin,
          );
        });

        describe("keyup events on the refresh generated password button", () => {
          it("skips acting on keyup events that have the shiftKey pressed in combination", () => {
            const refreshGeneratedPasswordButton = autofillInlineMenuList[
              "passwordGeneratorContainer"
            ].querySelector(".refresh-generated-password-button");

            refreshGeneratedPasswordButton.dispatchEvent(
              new KeyboardEvent("keyup", { code: "Space", shiftKey: true }),
            );

            expect(globalThis.parent.postMessage).not.toHaveBeenCalledWith(
              { command: "refreshGeneratedPassword", portKey },
              expectedOrigin,
            );
          });

          it("triggers a refresh of the generated password on press of the `Space` key", () => {
            const refreshGeneratedPasswordButton = autofillInlineMenuList[
              "passwordGeneratorContainer"
            ].querySelector(".refresh-generated-password-button");

            refreshGeneratedPasswordButton.dispatchEvent(
              new KeyboardEvent("keyup", { code: "Space" }),
            );

            expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
              { command: "refreshGeneratedPassword", portKey, token: "test-token" },
              expectedOrigin,
            );
          });

          it("focuses the fill generated password button on `ArrowLeft`", () => {
            const fillGeneratedPasswordButton = autofillInlineMenuList[
              "passwordGeneratorContainer"
            ].querySelector(".fill-generated-password-button");
            const refreshGeneratedPasswordButton = autofillInlineMenuList[
              "passwordGeneratorContainer"
            ].querySelector(".refresh-generated-password-button");
            jest.spyOn(fillGeneratedPasswordButton as HTMLElement, "focus");

            refreshGeneratedPasswordButton.dispatchEvent(
              new KeyboardEvent("keyup", { code: "ArrowLeft" }),
            );

            expect((fillGeneratedPasswordButton as HTMLElement).focus).toHaveBeenCalled();
          });
        });
      });
    });

    it("creates the build save login item view", async () => {
      postWindowMessage(
        createInitAutofillInlineMenuListMessageMock({
          showSaveLoginMenu: true,
          generatedPassword,
        }),
      );
      await flushPromises();

      expect(autofillInlineMenuList["inlineMenuListContainer"]).toMatchSnapshot();
    });
  });

  describe("global event listener handlers", () => {
    beforeEach(() => {
      postWindowMessage(createInitAutofillInlineMenuListMessageMock({ portKey }));
    });

    it("does not post a `checkAutofillInlineMenuButtonFocused` message to the parent if the inline menu is currently focused", () => {
      jest.spyOn(globalThis.document, "hasFocus").mockReturnValue(true);

      postWindowMessage({ command: "checkAutofillInlineMenuListFocused", token: "test-token" });

      expect(globalThis.parent.postMessage).not.toHaveBeenCalled();
    });

    it("does not post a `checkAutofillInlineMenuButtonFocused` message if the inline menu list is currently hovered", () => {
      jest.spyOn(globalThis.document, "hasFocus").mockReturnValue(false);
      jest
        .spyOn(autofillInlineMenuList["inlineMenuListContainer"], "querySelector")
        .mockReturnValue(autofillInlineMenuList["inlineMenuListContainer"]);

      postWindowMessage({ command: "checkAutofillInlineMenuListFocused", token: "test-token" });

      expect(globalThis.parent.postMessage).not.toHaveBeenCalled();
    });

    it("triggers a recheck of the list focus state on mouseout", async () => {
      jest.spyOn(globalThis.document, "removeEventListener");
      jest.spyOn(globalThis.document, "hasFocus").mockReturnValue(false);
      jest
        .spyOn(autofillInlineMenuList["inlineMenuListContainer"], "querySelector")
        .mockReturnValue(autofillInlineMenuList["inlineMenuListContainer"]);
      postWindowMessage({ command: "checkAutofillInlineMenuListFocused", token: "test-token" });
      await flushPromises();

      globalThis.document.dispatchEvent(new MouseEvent("mouseout"));
      expect(globalThis.document.removeEventListener).toHaveBeenCalledWith(
        "mouseout",
        autofillInlineMenuList["handleMouseOutEvent"],
      );
    });

    it("posts a `checkAutofillInlineMenuButtonFocused` message to the parent if the inline menu is not currently focused", () => {
      jest.spyOn(globalThis.document, "hasFocus").mockReturnValue(false);
      jest
        .spyOn(autofillInlineMenuList["inlineMenuListContainer"], "querySelector")
        .mockReturnValue(null);

      postWindowMessage({ command: "checkAutofillInlineMenuListFocused", token: "test-token" });

      expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
        { command: "checkAutofillInlineMenuButtonFocused", portKey, token: "test-token" },
        expectedOrigin,
      );
    });

    it("updates the list of ciphers", () => {
      postWindowMessage(createInitAutofillInlineMenuListMessageMock());
      const updateCiphersSpy = jest.spyOn(autofillInlineMenuList as any, "updateListItems");

      postWindowMessage({ command: "updateAutofillInlineMenuListCiphers", token: "test-token" });

      expect(updateCiphersSpy).toHaveBeenCalled();
    });

    describe("updating the password generator view", () => {
      let buildPasswordGeneratorSpy: jest.SpyInstance;
      let buildColorizedPasswordElementSpy: jest.SpyInstance;

      beforeEach(() => {
        buildPasswordGeneratorSpy = jest.spyOn(
          autofillInlineMenuList as any,
          "buildPasswordGenerator",
        );
        buildColorizedPasswordElementSpy = jest.spyOn(
          autofillInlineMenuList as any,
          "buildColorizedPasswordElement",
        );
      });

      it("skips updating the password generator if the user is not authed", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Locked,
          }),
        );
        await flushPromises();

        postWindowMessage({
          command: "updateAutofillInlineMenuGeneratedPassword",
          generatedPassword,
        });

        expect(buildColorizedPasswordElementSpy).not.toHaveBeenCalled();
      });

      it("skips update the password generator if the message does not contain a password", async () => {
        postWindowMessage(createInitAutofillInlineMenuListMessageMock());
        await flushPromises();

        postWindowMessage({
          command: "updateAutofillInlineMenuGeneratedPassword",
          token: "test-token",
        });

        expect(buildColorizedPasswordElementSpy).not.toHaveBeenCalled();
      });

      it("builds the password generator if the colorized password element is not present", async () => {
        postWindowMessage(createInitAutofillInlineMenuListMessageMock());
        await flushPromises();

        postWindowMessage({
          command: "updateAutofillInlineMenuGeneratedPassword",
          generatedPassword,
          token: "test-token",
        });

        expect(buildPasswordGeneratorSpy).toHaveBeenCalled();
      });

      it("replaces the colorized password element if it is present", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            generatedPassword,
          }),
        );
        await flushPromises();

        postWindowMessage({
          command: "updateAutofillInlineMenuGeneratedPassword",
          generatedPassword,
          token: "test-token",
        });

        expect(buildPasswordGeneratorSpy).toHaveBeenCalledTimes(1);
        expect(buildColorizedPasswordElementSpy).toHaveBeenCalledTimes(2);
      });
    });

    describe("displaying the save login view", () => {
      let buildSaveLoginInlineMenuSpy: jest.SpyInstance;

      beforeEach(() => {
        buildSaveLoginInlineMenuSpy = jest.spyOn(
          autofillInlineMenuList as any,
          "buildSaveLoginInlineMenu",
        );
      });

      it("skips displaying the save login item view if the user is not authenticated", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Locked,
          }),
        );
        await flushPromises();

        postWindowMessage({ command: "showSaveLoginInlineMenuList", token: "test-token" });

        expect(buildSaveLoginInlineMenuSpy).not.toHaveBeenCalled();
      });

      it("builds the save login item view", async () => {
        postWindowMessage(createInitAutofillInlineMenuListMessageMock());
        await flushPromises();

        postWindowMessage({ command: "showSaveLoginInlineMenuList", token: "test-token" });

        expect(buildSaveLoginInlineMenuSpy).toHaveBeenCalled();
      });
    });

    describe("directing user focus into the inline menu list", () => {
      it("sets ARIA attributes that define the list as a `dialog` to screen reader users", () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Locked,
            cipherList: [],
          }),
        );
        const inlineMenuContainerSetAttributeSpy = jest.spyOn(
          autofillInlineMenuList["inlineMenuListContainer"],
          "setAttribute",
        );

        postWindowMessage({ command: "focusAutofillInlineMenuList", token: "test-token" });

        expect(inlineMenuContainerSetAttributeSpy).toHaveBeenCalledWith("role", "dialog");
        expect(inlineMenuContainerSetAttributeSpy).toHaveBeenCalledWith("aria-modal", "true");
      });

      it("focuses the unlock button element if the user is not authenticated", async () => {
        postWindowMessage(
          createInitAutofillInlineMenuListMessageMock({
            authStatus: AuthenticationStatus.Locked,
            cipherList: [],
          }),
        );
        await flushPromises();
        const unlockButton =
          autofillInlineMenuList["inlineMenuListContainer"].querySelector("#unlock-button");
        jest.spyOn(unlockButton as HTMLElement, "focus");

        postWindowMessage({ command: "focusAutofillInlineMenuList", token: "test-token" });

        expect((unlockButton as HTMLElement).focus).toHaveBeenCalled();
      });

      it("focuses the new item button element if the cipher list is empty", async () => {
        postWindowMessage(createInitAutofillInlineMenuListMessageMock({ ciphers: [] }));
        await flushPromises();
        const newItemButton =
          autofillInlineMenuList["inlineMenuListContainer"].querySelector("#new-item-button");
        jest.spyOn(newItemButton as HTMLElement, "focus");

        postWindowMessage({ command: "focusAutofillInlineMenuList", token: "test-token" });

        expect((newItemButton as HTMLElement).focus).toHaveBeenCalled();
      });

      it("focuses the first cipher button element if the cipher list is populated", () => {
        postWindowMessage(createInitAutofillInlineMenuListMessageMock());
        const firstCipherItem =
          autofillInlineMenuList["inlineMenuListContainer"].querySelector(".fill-cipher-button");
        jest.spyOn(firstCipherItem as HTMLElement, "focus");

        postWindowMessage({ command: "focusAutofillInlineMenuList", token: "test-token" });

        expect((firstCipherItem as HTMLElement).focus).toHaveBeenCalled();
      });
    });

    describe("blur event", () => {
      it("posts a message to the parent window indicating that the inline menu has lost focus", () => {
        postWindowMessage(createInitAutofillInlineMenuListMessageMock({ portKey }));

        globalThis.dispatchEvent(new Event("blur"));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          { command: "autofillInlineMenuBlurred", portKey, token: "test-token" },
          expectedOrigin,
        );
      });
    });

    describe("keydown event", () => {
      beforeEach(() => {
        postWindowMessage(createInitAutofillInlineMenuListMessageMock({ portKey }));
      });

      it("skips redirecting keyboard focus when a KeyDown event triggers and the key is not a `Tab` or `Escape` key", () => {
        globalThis.document.dispatchEvent(new KeyboardEvent("keydown", { code: "test" }));

        expect(globalThis.parent.postMessage).not.toHaveBeenCalled();
      });

      it("redirects the inline menu focus out to the previous element on KeyDown of the `Tab+Shift` keys", () => {
        globalThis.document.dispatchEvent(
          new KeyboardEvent("keydown", { code: "Tab", shiftKey: true }),
        );

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          {
            command: "redirectAutofillInlineMenuFocusOut",
            direction: "previous",
            portKey,
            token: "test-token",
          },
          expectedOrigin,
        );
      });

      it("redirects the inline menu focus out to the next element on KeyDown of the `Tab` key", () => {
        globalThis.document.dispatchEvent(new KeyboardEvent("keydown", { code: "Tab" }));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          {
            command: "redirectAutofillInlineMenuFocusOut",
            direction: "next",
            portKey,
            token: "test-token",
          },
          expectedOrigin,
        );
      });

      it("redirects the inline menu focus out to the current element on KeyDown of the `Escape` key", () => {
        globalThis.document.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" }));

        expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
          {
            command: "redirectAutofillInlineMenuFocusOut",
            direction: "current",
            portKey,
            token: "test-token",
          },
          expectedOrigin,
        );
      });
    });
  });

  describe("handleResizeObserver", () => {
    beforeEach(() => {
      postWindowMessage(createInitAutofillInlineMenuListMessageMock({ portKey }));
    });

    it("ignores resize entries whose target is not the inline menu list", () => {
      const entries = [
        {
          target: mock<HTMLElement>(),
          contentRect: { height: 300 },
        },
      ];

      autofillInlineMenuList["handleResizeObserver"](entries as unknown as ResizeObserverEntry[]);

      expect(globalThis.parent.postMessage).not.toHaveBeenCalled();
    });

    it("posts a message to update the inline menu list height if the list container is resized", () => {
      const entries = [
        {
          target: autofillInlineMenuList["inlineMenuListContainer"],
          contentRect: { height: 300 },
        },
      ];

      autofillInlineMenuList["handleResizeObserver"](entries as unknown as ResizeObserverEntry[]);

      expect(globalThis.parent.postMessage).toHaveBeenCalledWith(
        {
          command: "updateAutofillInlineMenuListHeight",
          styles: { height: "300px" },
          portKey,
          token: "test-token",
        },
        expectedOrigin,
      );
    });
  });
});
