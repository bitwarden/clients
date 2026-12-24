import { app, MenuItem, MenuItemConstructorOptions } from "electron";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";

import { SafeShell } from "../../platform/main/safe-shell.main";
import { DesktopSettingsService } from "../../platform/services/desktop-settings.service";

import { AboutMenu } from "./menu.about";
import { HelpMenu } from "./menu.help";

jest.mock("electron", () => ({
  app: { exit: jest.fn(), quit: jest.fn(), relaunch: jest.fn() },
}));

jest.mock("../platform-utils.main", () => ({
  isMacAppStore: jest.fn().mockReturnValue(false),
  isWindowsStore: jest.fn().mockReturnValue(false),
}));

describe("HelpMenu", () => {
  describe("hardware acceleration", () => {
    it("saves the setting and quits normally, so that it is written to disk", async () => {
      const setHardwareAcceleration = jest.fn().mockResolvedValue(undefined);
      const menu = new HelpMenu(
        { t: (s: string) => s } as unknown as I18nService,
        { send: jest.fn() } as unknown as MessagingService,
        { setHardwareAcceleration } as unknown as DesktopSettingsService,
        "https://vault.example.com",
        true,
        null as unknown as AboutMenu,
        {} as SafeShell,
      );
      const troubleshooting = menu.items.find((item) => item.id === "troubleshooting");
      const toggle = (troubleshooting?.submenu as MenuItemConstructorOptions[]).find(
        (item) => item.id === "hardwareAcceleration",
      );

      await toggle?.click?.({} as MenuItem, undefined, {} as KeyboardEvent);

      expect(setHardwareAcceleration).toHaveBeenCalledWith(false);
      expect(app.relaunch).toHaveBeenCalled();
      expect(app.quit).toHaveBeenCalled();
      // `app.exit` skips `will-quit`, where storage writes the setting to disk.
      expect(app.exit).not.toHaveBeenCalled();
    });
  });
});
