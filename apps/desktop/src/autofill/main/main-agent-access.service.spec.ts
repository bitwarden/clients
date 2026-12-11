/* eslint-disable @typescript-eslint/no-unsafe-function-type */

import { stat } from "fs/promises";

import { ipcMain } from "electron";

import { MainAgentAccessService } from "./main-agent-access.service";

jest.mock("electron", () => ({
  app: {
    getPath: jest.fn(() => "/Applications/Bitwarden.app/Contents/MacOS/Bitwarden"),
    isPackaged: true,
  },
  ipcMain: { handle: jest.fn() },
}));

jest.mock("fs/promises", () => ({ stat: jest.fn() }));

jest.mock("../../main/platform-utils.main", () => ({
  isAppImage: jest.fn(() => false),
  isFlatpak: jest.fn(() => false),
  isMacAppStore: jest.fn(() => false),
  isSnapStore: jest.fn(() => false),
  isWindows: jest.fn(() => false),
}));

describe("MainAgentAccessService", () => {
  let handlers: Map<string, Function>;

  beforeEach(() => {
    handlers = new Map();
    (ipcMain.handle as jest.Mock).mockImplementation((channel: string, handler: Function) =>
      handlers.set(channel, handler),
    );
    new MainAgentAccessService();
  });

  describe("client setup", () => {
    const bwAccess = "/Applications/Bitwarden.app/Contents/MacOS/bw-access";
    const platform = jest.requireMock("../../main/platform-utils.main");
    const originalSock = process.env.BITWARDEN_ACCESS_SOCK;

    beforeEach(() => {
      delete process.env.BITWARDEN_ACCESS_SOCK;
      platform.isMacAppStore.mockReturnValue(false);
      platform.isAppImage.mockReturnValue(false);
      platform.isSnapStore.mockReturnValue(false);
      platform.isFlatpak.mockReturnValue(false);
      platform.isWindows.mockReturnValue(false);
      jest.requireMock("electron").app.isPackaged = true;
      (stat as jest.Mock).mockReset().mockResolvedValue({ isFile: () => true });
    });

    afterEach(() => {
      if (originalSock === undefined) {
        delete process.env.BITWARDEN_ACCESS_SOCK;
      } else {
        process.env.BITWARDEN_ACCESS_SOCK = originalSock;
      }
    });

    const clientSetup = () => handlers.get("agentaccess.clientsetup")!();

    it("finds bw-access next to the app binary", async () => {
      await expect(clientSetup()).resolves.toEqual({
        status: "found",
        path: bwAccess,
        windows: false,
        socketPath: undefined,
      });
      expect(stat).toHaveBeenCalledWith(bwAccess);
    });

    it("reports the expected path when bw-access is missing", async () => {
      (stat as jest.Mock).mockRejectedValue(new Error("ENOENT"));

      await expect(clientSetup()).resolves.toMatchObject({ status: "notFound", path: bwAccess });
    });

    describe("BITWARDEN_ACCESS_SOCK", () => {
      const electron = jest.requireMock("electron");

      beforeEach(() => {
        process.env.BITWARDEN_ACCESS_SOCK = "/tmp/debug/.bitwarden-access.sock";
      });

      afterEach(() => {
        electron.app.isPackaged = true;
      });

      it("is included by an unpackaged run", async () => {
        electron.app.isPackaged = false;

        await expect(clientSetup()).resolves.toMatchObject({
          socketPath: "/tmp/debug/.bitwarden-access.sock",
        });
      });

      it("is ignored by a packaged app", async () => {
        electron.app.isPackaged = true;

        const setup = await clientSetup();

        expect(setup.socketPath).toBeUndefined();
      });
    });

    it("looks for bw-access.exe and ignores the socket override on Windows", async () => {
      platform.isWindows.mockReturnValue(true);
      jest.requireMock("electron").app.isPackaged = false;
      process.env.BITWARDEN_ACCESS_SOCK = "/tmp/debug/.bitwarden-access.sock";

      const setup = await clientSetup();

      expect(setup).toMatchObject({ status: "found", windows: true, socketPath: undefined });
      expect(setup.path).toMatch(/bw-access\.exe$/);
    });

    describe("BITWARDEN_ACCESS_BIN", () => {
      const devBinary = "/repo/apps/desktop/desktop_native/dist/bw-access.darwin-arm64";
      const electron = jest.requireMock("electron");
      const originalBin = process.env.BITWARDEN_ACCESS_BIN;

      beforeEach(() => {
        process.env.BITWARDEN_ACCESS_BIN = devBinary;
      });

      afterEach(() => {
        electron.app.isPackaged = true;
        if (originalBin === undefined) {
          delete process.env.BITWARDEN_ACCESS_BIN;
        } else {
          process.env.BITWARDEN_ACCESS_BIN = originalBin;
        }
      });

      it("points an unpackaged run at the locally built bw-access", async () => {
        electron.app.isPackaged = false;

        await expect(clientSetup()).resolves.toMatchObject({ status: "found", path: devBinary });
        expect(stat).toHaveBeenCalledWith(devBinary);
      });

      it("is ignored by a packaged app", async () => {
        electron.app.isPackaged = true;

        await expect(clientSetup()).resolves.toMatchObject({ status: "found", path: bwAccess });
        expect(stat).toHaveBeenCalledWith(bwAccess);
      });
    });

    it("is unsupported in the Mac App Store build, which does not ship bw-access", async () => {
      platform.isMacAppStore.mockReturnValue(true);

      await expect(clientSetup()).resolves.toEqual({
        status: "unsupported",
        reason: "macAppStore",
      });
      expect(stat).not.toHaveBeenCalled();
    });

    it.each(["isAppImage", "isSnapStore", "isFlatpak"])(
      "is unsupported when %s, since the app binary path is not stable",
      async (check) => {
        platform[check].mockReturnValue(true);

        await expect(clientSetup()).resolves.toEqual({
          status: "unsupported",
          reason: "unstablePath",
        });
        expect(stat).not.toHaveBeenCalled();
      },
    );

    it("does not apply the unstable path check to an unpackaged run", async () => {
      jest.requireMock("electron").app.isPackaged = false;
      platform.isFlatpak.mockReturnValue(true);

      await expect(clientSetup()).resolves.toMatchObject({ status: "found" });
    });
  });
});
