import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { app } from "electron";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { autostart } from "@bitwarden/desktop-napi";

import { Main } from "../main";
import { DesktopSettingsService } from "../platform/services/desktop-settings.service";

import { AUTOSTART_FLAG, MessagingMain } from "./messaging.main";

jest.mock("electron", () => ({
  app: { getPath: jest.fn(), setLoginItemSettings: jest.fn() },
  ipcMain: { on: jest.fn() },
}));

jest.mock("@bitwarden/desktop-napi", () => ({
  autostart: { setAutostart: jest.fn().mockResolvedValue(undefined) },
}));

describe("MessagingMain", () => {
  const originalPlatform = process.platform;
  let installDir: string;
  let electronBinary: string;

  const setPlatform = (platform: NodeJS.Platform) => {
    Object.defineProperty(process, "platform", { value: platform, configurable: true });
  };

  const initWithOpenAtLogin = async (openAtLogin: boolean) => {
    const settings = mock<DesktopSettingsService>();
    settings.openAtLogin$ = of(openAtLogin);
    await new MessagingMain(mock<Main>(), settings).init();
  };

  beforeEach(() => {
    jest.useFakeTimers();
    // Mirror the packaged layout: the Electron binary is always named "bitwarden-app".
    installDir = fs.mkdtempSync(path.join(os.tmpdir(), "bw-messaging-main-"));
    electronBinary = path.join(installDir, "bitwarden-app");
    fs.writeFileSync(electronBinary, "");
    jest.mocked(app.getPath).mockReturnValue(electronBinary);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
    setPlatform(originalPlatform);
    fs.rmSync(installDir, { recursive: true, force: true });
  });

  describe("open at login on Linux", () => {
    beforeEach(() => setPlatform("linux"));

    it("autostarts the launcher script when it is installed next to the binary", async () => {
      const launcher = path.join(installDir, "bitwarden");
      fs.writeFileSync(launcher, "");

      await initWithOpenAtLogin(true);

      expect(autostart.setAutostart).toHaveBeenCalledWith(true, {
        execPath: launcher,
        autostartFlag: AUTOSTART_FLAG,
      });
    });

    it("falls back to the binary when there is no launcher script", async () => {
      await initWithOpenAtLogin(true);

      expect(autostart.setAutostart).toHaveBeenCalledWith(true, {
        execPath: electronBinary,
        autostartFlag: AUTOSTART_FLAG,
      });
    });

    it("disables autostart when the setting is off", async () => {
      await initWithOpenAtLogin(false);

      expect(autostart.setAutostart).toHaveBeenCalledWith(false, expect.anything());
    });
  });

  it("uses Electron's login item API on other platforms", async () => {
    setPlatform("darwin");

    await initWithOpenAtLogin(true);

    expect(app.setLoginItemSettings).toHaveBeenCalledWith({
      openAtLogin: true,
      args: [AUTOSTART_FLAG],
    });
    expect(autostart.setAutostart).not.toHaveBeenCalled();
  });
});
