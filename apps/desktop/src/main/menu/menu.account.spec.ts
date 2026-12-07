import { BrowserWindow, dialog } from "electron";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { UrlType } from "@bitwarden/common/platform/misc/safe-urls";

import { SafeShell } from "../../platform/main/safe-shell.main";
import * as utils from "../platform-utils.main";

import { AccountMenu } from "./menu.account";

jest.mock("electron", () => ({
  BrowserWindow: jest.fn(),
  dialog: { showMessageBox: jest.fn() },
}));

jest.mock("../platform-utils.main", () => ({
  isMacAppStore: jest.fn().mockReturnValue(false),
  isWindowsStore: jest.fn().mockReturnValue(false),
}));

function makeMenu(
  isLocked = false,
  hasPremium = false,
  webVaultUrl = "https://vault.bitwarden.com",
): AccountMenu {
  const i18nService = {
    t: (s: string, p1?: string) => (p1 ? `${s}:${p1}` : s),
  } as unknown as I18nService;
  const messagingService = { send: jest.fn() } as unknown as MessagingService;
  const window = {} as BrowserWindow;
  const shell = { openExternal: jest.fn() } as unknown as SafeShell;
  return new AccountMenu(
    i18nService,
    messagingService,
    webVaultUrl,
    window,
    isLocked,
    true,
    hasPremium,
    shell,
    false,
  );
}

describe("AccountMenu", () => {
  const mockedIsMacAppStore = jest.mocked(utils.isMacAppStore);
  const mockedIsWindowsStore = jest.mocked(utils.isWindowsStore);

  afterEach(() => {
    mockedIsMacAppStore.mockReturnValue(false);
    mockedIsWindowsStore.mockReturnValue(false);
  });

  describe("premiumMembership", () => {
    it("is visible when the user does not have premium", () => {
      const menu = makeMenu(false, false);
      expect((menu as any).premiumMembership.visible).toBe(true);
    });

    it("is not visible when the user has premium", () => {
      const menu = makeMenu(false, true);
      expect((menu as any).premiumMembership.visible).toBe(false);
    });

    it("is not visible in the mac app store", () => {
      mockedIsMacAppStore.mockReturnValue(true);
      const menu = makeMenu(false, false);
      expect((menu as any).premiumMembership.visible).toBe(false);
    });

    it("is not visible in the windows store", () => {
      mockedIsWindowsStore.mockReturnValue(true);
      const menu = makeMenu(false, false);
      expect((menu as any).premiumMembership.visible).toBe(false);
    });

    it("is disabled when the vault is locked", () => {
      const menu = makeMenu(true, false);
      expect((menu as any).premiumMembership.enabled).toBe(false);
    });

    it("sends the openPremium message on click", () => {
      const menu = makeMenu();
      const messagingService = (menu as any)._messagingService as jest.Mocked<MessagingService>;
      (menu as any).premiumMembership.click();
      expect(messagingService.send).toHaveBeenCalledWith("openPremium", undefined);
    });
  });

  describe("twoStepLogin", () => {
    const mockedShowMessageBox = jest.mocked(dialog.showMessageBox);

    beforeEach(() => {
      mockedShowMessageBox.mockReset();
      mockedShowMessageBox.mockResolvedValue({ response: 1, checkboxChecked: false });
    });

    it("names the user's own web vault host in the confirmation text", async () => {
      const menu = makeMenu(false, false, "https://vault.bitwarden.eu");

      await (menu as any).twoStepLogin.click();

      const options = mockedShowMessageBox.mock.calls[0][1] as Electron.MessageBoxOptions;
      expect(options.detail).toContain("vault.bitwarden.eu");
      expect(options.detail).not.toContain("vault.bitwarden.com");
    });

    it("names a self-hosted web vault host in the confirmation text", async () => {
      const menu = makeMenu(false, false, "https://bitwarden.example.org:8443");

      await (menu as any).twoStepLogin.click();

      const options = mockedShowMessageBox.mock.calls[0][1] as Electron.MessageBoxOptions;
      expect(options.detail).toContain("bitwarden.example.org");
    });

    it("opens the user's own web vault when confirmed", async () => {
      mockedShowMessageBox.mockResolvedValue({ response: 0, checkboxChecked: false });
      const menu = makeMenu(false, false, "https://vault.bitwarden.eu");
      const shell = (menu as any).shell as jest.Mocked<SafeShell>;

      await (menu as any).twoStepLogin.click();

      expect(shell.openExternal).toHaveBeenCalledWith("https://vault.bitwarden.eu", UrlType.WebUrl);
    });
  });
});
