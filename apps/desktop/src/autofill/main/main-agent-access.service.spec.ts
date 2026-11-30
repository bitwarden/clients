/* eslint-disable @typescript-eslint/no-unsafe-function-type */

import { stat } from "fs/promises";

import { ipcMain } from "electron";
import { mock } from "jest-mock-extended";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { agent_access } from "@bitwarden/desktop-napi";

import { WindowMain } from "../../main/window.main";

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

jest.mock("@bitwarden/desktop-napi", () => ({
  agent_access: {
    AgentAccessState: { serve: jest.fn() },
    OutcomeStatus: {
      Approved: "approved",
      Denied: "denied",
      NotFound: "notFound",
      Locked: "locked",
      Timeout: "timeout",
      Error: "error",
      Disabled: "disabled",
    },
  },
}));

describe("MainAgentAccessService", () => {
  let handlers: Map<string, Function>;
  let messaging: ReturnType<typeof mock<MessagingService>>;
  let log: ReturnType<typeof mock<LogService>>;
  const { agent_access: napi } = jest.requireMock("@bitwarden/desktop-napi");
  const listener = () => ({ isRunning: jest.fn(() => true), stop: jest.fn() });
  let service: MainAgentAccessService;

  const request = (kind: agent_access.AgentRequestKind): agent_access.AgentRequest => ({
    kind,
    requester: { app: { name: "claude", pid: 3 }, chain: [], bundledCli: false },
    deadline: Date.now() + 60_000,
  });

  beforeEach(() => {
    jest.useFakeTimers();
    handlers = new Map();
    (ipcMain.handle as jest.Mock).mockImplementation((channel: string, handler: Function) =>
      handlers.set(channel, handler),
    );
    const windowMain = { win: { isDestroyed: () => false } } as unknown as WindowMain;

    messaging = mock<MessagingService>();
    log = mock<LogService>();
    napi.AgentAccessState.serve.mockReset();
    service = new MainAgentAccessService(log, messaging, windowMain, jest.fn());
    handlers.get("agentaccess.ready")!();
  });

  afterEach(() => jest.useRealTimers());

  it("on stop, denies pending agent access requests", async () => {
    const credential = service.answer(request({ type: "credential", query: { domain: "x" } }));

    handlers.get("agentaccess.stop")!();

    await expect(credential).resolves.toEqual({ status: "denied" });
  });

  describe("outcome mapping", () => {
    const ask = () => {
      const pending = service.answer(request({ type: "credential", query: { domain: "x" } }));
      const { requestId } = messaging.send.mock.calls.at(-1)![1] as { requestId: number };
      return { pending, requestId };
    };

    it.each([
      ["notFound", "notFound"],
      ["locked", "locked"],
      ["timeout", "timeout"],
      ["denied", "denied"],
      ["error", "error"],
      ["disabled", "disabled"],
      ["bogus", "denied"],
    ])("maps renderer outcome %s to native %s", async (sent, expected) => {
      const { pending, requestId } = ask();

      await handlers.get("agentaccess.response")!({}, { requestId, outcome: { status: sent } });

      await expect(pending).resolves.toEqual({ status: expected });
    });

    it("returns the credential only on approval", async () => {
      const credential = { username: "u", password: "p" };
      const { pending, requestId } = ask();

      await handlers.get("agentaccess.response")!(
        {},
        { requestId, outcome: { status: "approved", credential } },
      );

      await expect(pending).resolves.toEqual({ status: "approved", credential });
    });

    describe("operations", () => {
      const askOperation = () => {
        const pending = service.answer(
          request({ type: "operation", op: "status", argsJson: "{}" }),
        );
        const { requestId } = messaging.send.mock.calls.at(-1)![1] as { requestId: number };
        return { pending, requestId };
      };

      it("returns the result only on approval", async () => {
        const resultJson = '{"locked":false}';
        const { pending, requestId } = askOperation();

        await handlers.get("agentaccess.response")!(
          {},
          { requestId, outcome: { status: "approved", resultJson } },
        );

        await expect(pending).resolves.toEqual({ status: "approved", resultJson });
      });

      it.each(["denied", "notFound", "locked", "timeout", "error", "disabled", "bogus"])(
        "drops a result and a credential sent with %s",
        async (status) => {
          const { pending, requestId } = askOperation();
          const outcome = { status, resultJson: '{"x":1}', credential: { password: "p" } };

          await handlers.get("agentaccess.response")!({}, { requestId, outcome });

          const native = await pending;
          expect(native).not.toHaveProperty("resultJson");
          expect(native).not.toHaveProperty("credential");
        },
      );

      it("sends the operation to the renderer with its arguments", () => {
        askOperation();

        expect(messaging.send).toHaveBeenLastCalledWith(
          "agentaccess.request",
          expect.objectContaining({ kind: { type: "operation", op: "status", argsJson: "{}" } }),
        );
      });
    });

    it("answers timeout when the renderer never responds", async () => {
      const pending = service.answer({
        ...request({ type: "credential", query: {} }),
        deadline: Date.now() + 1000,
      });

      await jest.advanceTimersByTimeAsync(2000);

      await expect(pending).resolves.toEqual({ status: "timeout" });
    });
  });

  describe("listener lifecycle", () => {
    const init = () => handlers.get("agentaccess.init")!();
    const isLoaded = () => handlers.get("agentaccess.isloaded")!();

    it("is not loaded before init", () => {
      expect(isLoaded()).toBe(false);
    });

    it("starts the listener once and reports it running", async () => {
      napi.AgentAccessState.serve.mockResolvedValue(listener());

      await expect(init()).resolves.toBe(true);
      await expect(init()).resolves.toBe(true);

      expect(napi.AgentAccessState.serve).toHaveBeenCalledTimes(1);
      expect(isLoaded()).toBe(true);
    });

    it("logs and reports failure when the listener cannot start", async () => {
      napi.AgentAccessState.serve.mockRejectedValue(new Error("path must be shorter than SUN_LEN"));

      await expect(init()).resolves.toBe(false);

      expect(log.error).toHaveBeenCalled();
      expect(isLoaded()).toBe(false);
    });

    it("stops the listener on stop and starts a new one on the next init", async () => {
      const first = listener();
      napi.AgentAccessState.serve.mockResolvedValueOnce(first).mockResolvedValueOnce(listener());
      await init();

      handlers.get("agentaccess.stop")!();

      expect(first.stop).toHaveBeenCalled();
      expect(isLoaded()).toBe(false);
      await init();
      expect(napi.AgentAccessState.serve).toHaveBeenCalledTimes(2);
    });

    it("hands each request from the listener to the renderer", async () => {
      napi.AgentAccessState.serve.mockResolvedValue(listener());
      await init();
      const onRequest = napi.AgentAccessState.serve.mock.calls[0][0];

      const pending = onRequest(null, request({ type: "credential", query: { domain: "x" } }));
      const { requestId } = messaging.send.mock.calls.at(-1)![1] as { requestId: number };
      await handlers.get("agentaccess.response")!({}, { requestId, outcome: { status: "locked" } });

      await expect(pending).resolves.toEqual({ status: "locked" });
    });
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
