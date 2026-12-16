import { EventEmitter } from "events";

import { app, BrowserWindow, globalShortcut } from "electron";
import { mock, MockProxy } from "jest-mock-extended";

import { IpcService } from "@bitwarden/common/platform/ipc";
import { autotype } from "@bitwarden/desktop-napi";
import { LogService } from "@bitwarden/logging";
import {
  AutotypeDriver,
  IpcClient,
  autotypeRequestGetCredentials,
  registerAutotypeHandlers,
} from "@bitwarden/sdk-internal";

import { WindowMain } from "../../main/window.main";
import { DEFAULT_KEYBOARD_SHORTCUT } from "../models/main-autotype-keyboard-shortcut";

import {
  GET_CREDENTIALS_TIMEOUT_MS,
  MainDesktopAutotypeService,
} from "./main-desktop-autotype.service";

jest.mock("electron", () => ({
  app: {
    on: jest.fn(),
  },
  globalShortcut: {
    register: jest.fn(),
    unregister: jest.fn(),
    isRegistered: jest.fn(),
  },
}));

jest.mock("@bitwarden/desktop-napi", () => ({
  autotype: {
    getRunningApps: jest.fn(),
    getActiveApp: jest.fn(),
    executeAutotype: jest.fn(),
  },
}));

jest.mock("@bitwarden/sdk-internal", () => ({
  registerAutotypeHandlers: jest.fn(),
  autotypeRequestGetCredentials: jest.fn(),
}));

// A window that emits "closed" like a BrowserWindow, with its own web contents
function fakeWindow(): BrowserWindow {
  return Object.assign(new EventEmitter(), {
    isDestroyed: jest.fn(() => false),
    webContents: {},
  }) as unknown as BrowserWindow;
}

describe("MainDesktopAutotypeService", () => {
  const defaultShortcut = DEFAULT_KEYBOARD_SHORTCUT.join("+");
  const runningApps: autotype.RunningApp[] = [
    { name: "App A", path: "%LOCALAPPDATA%\\AppA\\app-a.exe" },
    { name: "App B", path: "C:\\Program Files\\AppB\\app-b.exe" },
  ];
  const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform")!;

  let mockLogService: MockProxy<LogService>;
  let mockWindowMain: MockProxy<WindowMain>;
  let mockIpcClient: IpcClient;
  let mockIpcService: MockProxy<IpcService>;
  let service: MainDesktopAutotypeService;

  const setPlatform = (platform: NodeJS.Platform) =>
    Object.defineProperty(process, "platform", { value: platform });

  // The handler the service gave `app.on` for an event
  const appHandler = (event: string) =>
    (app.on as jest.Mock).mock.calls.find(([name]) => name === event)?.[1];

  // The callback the service registered for the shortcut
  const shortcutCallback = (): (() => void) =>
    (globalShortcut.register as jest.Mock).mock.calls[0][1];

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  // The focused app, as `getActiveApp` returns it
  const focusedApp: autotype.ActiveApp = {
    name: "Notepad",
    path: "%WINDIR%\\notepad.exe",
    windowId: 1234,
    pid: 5678,
  };

  // Stands in for the signal `AbortSignal.timeout(...)` returns. The desktop test environment's
  // jsdom predates `AbortSignal.timeout`, which Electron provides.
  let timeoutSignal: AbortSignal;
  const originalTimeout = (AbortSignal as any).timeout;

  beforeEach(() => {
    jest.clearAllMocks();
    setPlatform("win32");

    mockLogService = mock<LogService>();
    mockWindowMain = mock<WindowMain>();
    mockWindowMain.win = fakeWindow();
    mockIpcClient = {} as IpcClient;
    mockIpcService = mock<IpcService>({ client: mockIpcClient });

    (globalShortcut.register as jest.Mock).mockReturnValue(true);
    (globalShortcut.isRegistered as jest.Mock).mockReturnValue(false);
    (registerAutotypeHandlers as jest.Mock).mockResolvedValue(undefined);
    (autotype.getRunningApps as jest.Mock).mockResolvedValue(runningApps);
    (autotype.getActiveApp as jest.Mock).mockResolvedValue(focusedApp);
    (autotype.executeAutotype as jest.Mock).mockResolvedValue(undefined);
    (autotypeRequestGetCredentials as jest.Mock).mockResolvedValue({
      credentials: { username: "user", password: "pw" },
    });
    timeoutSignal = new AbortController().signal;
    (AbortSignal as any).timeout = jest.fn(() => timeoutSignal);

    // Created manually since this service does not use Angular DI
    service = new MainDesktopAutotypeService(mockLogService, mockWindowMain, mockIpcService);
  });

  afterEach(() => {
    (AbortSignal as any).timeout = originalTimeout;
  });

  afterAll(() => {
    Object.defineProperty(process, "platform", originalPlatform);
  });

  // Initializes the service and returns the driver it registered with the SDK
  async function registeredDriver(): Promise<AutotypeDriver> {
    await service.init();
    return (registerAutotypeHandlers as jest.Mock).mock.calls[0][1];
  }

  describe("constructor", () => {
    it("should create the service", () => {
      expect(service).toBeTruthy();
    });

    it("starts with the default shortcut and nothing registered", () => {
      expect(service["autotypeKeyboardShortcut"]?.getArrayFormat()).toEqual(
        DEFAULT_KEYBOARD_SHORTCUT,
      );
      expect(globalShortcut.register).not.toHaveBeenCalled();
    });
  });

  describe("init", () => {
    it("should register the Autotype IPC handlers on the IPC client", async () => {
      await service.init();

      expect(registerAutotypeHandlers).toHaveBeenCalledTimes(1);
      expect(registerAutotypeHandlers).toHaveBeenCalledWith(mockIpcClient, expect.anything());
    });

    it("should log an error and resolve when the handlers can't be registered", async () => {
      const error = new Error("registration failed");
      (registerAutotypeHandlers as jest.Mock).mockRejectedValue(error);

      await expect(service.init()).resolves.toBeUndefined();

      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to register the Autotype IPC handlers.",
        error,
      );
    });

    it("starts watching for the main window's renderer going away", async () => {
      await service.init();

      expect(app.on).toHaveBeenCalledWith("render-process-gone", expect.any(Function));
      expect(app.on).toHaveBeenCalledWith("browser-window-created", expect.any(Function));
    });
  });

  describe("listRunningApps", () => {
    it("should return the running apps from desktop native", async () => {
      await expect(service.listRunningApps()).resolves.toEqual(runningApps);
    });

    it("should not log anything when the apps are listed", async () => {
      await service.listRunningApps();

      expect(mockLogService.debug).not.toHaveBeenCalled();
      expect(mockLogService.info).not.toHaveBeenCalled();
      expect(mockLogService.warning).not.toHaveBeenCalled();
      expect(mockLogService.error).not.toHaveBeenCalled();
    });

    it("should return an empty list and log an error when the apps can't be listed", async () => {
      const error = new Error("listing failed");
      (autotype.getRunningApps as jest.Mock).mockRejectedValue(error);

      await expect(service.listRunningApps()).resolves.toEqual([]);

      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to list the running apps for Autotype.",
        error,
      );
    });
  });

  describe("Autotype IPC driver", () => {
    it("should answer a running apps request with the running apps", async () => {
      const driver = await registeredDriver();

      await expect(driver.list_running_apps()).resolves.toEqual(runningApps);
    });

    it("should answer a running apps request with an empty list when the apps can't be listed", async () => {
      (autotype.getRunningApps as jest.Mock).mockRejectedValue(new Error("listing failed"));
      const driver = await registeredDriver();

      await expect(driver.list_running_apps()).resolves.toEqual([]);
    });

    it("applies a requested shortcut, then turning Autotype on and off", async () => {
      const driver = await registeredDriver();

      await expect(driver.set_autotype_keyboard_shortcut(["Control", "Alt", "K"])).resolves.toBe(
        true,
      );
      await expect(driver.set_autotype_enabled(true)).resolves.toBe(true);
      await expect(driver.set_autotype_enabled(false)).resolves.toBe(true);

      expect(globalShortcut.register).toHaveBeenCalledWith("Control+Alt+K", expect.any(Function));
      expect(globalShortcut.unregister).toHaveBeenCalledWith("Control+Alt+K");
    });
  });

  describe("setAutotypeEnabled", () => {
    it("registers the current shortcut when turned on", () => {
      expect(service.setAutotypeEnabled(true)).toBe(true);

      expect(globalShortcut.register).toHaveBeenCalledTimes(1);
      expect(globalShortcut.register).toHaveBeenCalledWith(defaultShortcut, expect.any(Function));
    });

    it("doesn't register again when it's already on with that shortcut", () => {
      service.setAutotypeEnabled(true);

      expect(service.setAutotypeEnabled(true)).toBe(true);

      expect(globalShortcut.register).toHaveBeenCalledTimes(1);
    });

    it("reports and logs a failure when another app already holds the shortcut", () => {
      (globalShortcut.register as jest.Mock).mockReturnValue(false);

      expect(service.setAutotypeEnabled(true)).toBe(false);

      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to register the Autotype keyboard shortcut.",
      );
      service.setAutotypeEnabled(false);
      expect(globalShortcut.unregister).not.toHaveBeenCalled();
    });

    it("unregisters the shortcut it registered when turned off", () => {
      service.setAutotypeEnabled(true);

      expect(service.setAutotypeEnabled(false)).toBe(true);

      expect(globalShortcut.unregister).toHaveBeenCalledWith(defaultShortcut);
    });

    it("never unregisters a shortcut it didn't register, such as the Autotype MVP's", () => {
      // The MVP registers the same default shortcut in this process
      (globalShortcut.isRegistered as jest.Mock).mockReturnValue(true);

      expect(service.setAutotypeEnabled(false)).toBe(true);
      service.dispose();

      expect(globalShortcut.unregister).not.toHaveBeenCalled();
    });

    it("turns on again after being turned off", () => {
      service.setAutotypeEnabled(true);
      service.setAutotypeEnabled(false);

      expect(service.setAutotypeEnabled(true)).toBe(true);

      expect(globalShortcut.register).toHaveBeenCalledTimes(2);
    });
  });

  describe("setAutotypeKeyboardShortcut", () => {
    it("sets the shortcut without registering it while Autotype is off", () => {
      expect(service.setAutotypeKeyboardShortcut(["Super", "K"])).toBe(true);

      expect(globalShortcut.register).not.toHaveBeenCalled();
      service.setAutotypeEnabled(true);
      expect(globalShortcut.register).toHaveBeenCalledWith("Super+K", expect.any(Function));
    });

    it("moves the registration to the new shortcut while Autotype is on", () => {
      service.setAutotypeEnabled(true);

      expect(service.setAutotypeKeyboardShortcut(["Super", "K"])).toBe(true);

      expect(globalShortcut.unregister).toHaveBeenCalledWith(defaultShortcut);
      expect(globalShortcut.register).toHaveBeenLastCalledWith("Super+K", expect.any(Function));
    });

    it("changes nothing when the same shortcut is set while Autotype is on", () => {
      service.setAutotypeEnabled(true);

      expect(service.setAutotypeKeyboardShortcut([...DEFAULT_KEYBOARD_SHORTCUT])).toBe(true);

      expect(globalShortcut.unregister).not.toHaveBeenCalled();
      expect(globalShortcut.register).toHaveBeenCalledTimes(1);
    });

    it("is off and reports a failure when the new shortcut is held by another app", () => {
      service.setAutotypeEnabled(true);
      (globalShortcut.register as jest.Mock).mockReturnValue(false);

      expect(service.setAutotypeKeyboardShortcut(["Super", "K"])).toBe(false);

      expect(globalShortcut.unregister).toHaveBeenCalledWith(defaultShortcut);
      expect(service["registeredShortcut"]).toBeNull();
    });

    it("turns Autotype off and keeps no shortcut when the new one is invalid", () => {
      service.setAutotypeEnabled(true);

      expect(service.setAutotypeKeyboardShortcut(["Shift", "1"])).toBe(false);

      expect(globalShortcut.unregister).toHaveBeenCalledWith(defaultShortcut);
      // A later "on" must not register the shortcut from before, which can be another account's
      expect(service.setAutotypeEnabled(true)).toBe(false);
      expect(globalShortcut.register).toHaveBeenCalledTimes(1);
    });

    it.each([[["Shift", "1"]], [{}], ["Ctrl+K"], [["Control", 5]], [null]])(
      "rejects the invalid shortcut %j",
      (shortcut) => {
        expect(service.setAutotypeKeyboardShortcut(shortcut as unknown as string[])).toBe(false);
      },
    );

    it("can be turned on again once a valid shortcut is set after an invalid one", () => {
      service.setAutotypeKeyboardShortcut(["Shift", "1"]);

      service.setAutotypeKeyboardShortcut(["Super", "K"]);

      expect(service.setAutotypeEnabled(true)).toBe(true);
      expect(globalShortcut.register).toHaveBeenCalledWith("Super+K", expect.any(Function));
    });
  });

  describe("off Windows", () => {
    it.each<NodeJS.Platform>(["darwin", "linux"])(
      "ignores the requests on %s and registers nothing",
      (platform) => {
        setPlatform(platform);

        expect(service.setAutotypeKeyboardShortcut(["Super", "K"])).toBe(false);
        expect(service.setAutotypeEnabled(true)).toBe(false);
        expect(service.setAutotypeEnabled(false)).toBe(false);

        expect(globalShortcut.register).not.toHaveBeenCalled();
        expect(globalShortcut.unregister).not.toHaveBeenCalled();
      },
    );
  });

  describe("when the shortcut is pressed", () => {
    // UTF-16 code units of a string
    const codes = (text: string) => [...text].map((char) => char.charCodeAt(0));

    // Turns Autotype on, presses the shortcut, and waits for the run to finish
    async function pressShortcut() {
      service.setAutotypeEnabled(true);
      shortcutCallback()();
      await flush();
    }

    it("types the username, Tab and the password into the focused app", async () => {
      // Copied when typed, because the array is zero-filled afterwards
      let typed: number[] = [];
      (autotype.executeAutotype as jest.Mock).mockImplementation(async (_app, input: number[]) => {
        typed = [...input];
      });

      await pressShortcut();

      expect(autotype.executeAutotype).toHaveBeenCalledWith(
        focusedApp,
        expect.any(Array),
        DEFAULT_KEYBOARD_SHORTCUT,
      );
      expect(typed).toEqual([...codes("user"), 0x09, ...codes("pw")]);
    });

    it("types UTF-16 code units, so characters outside the BMP become two", async () => {
      (autotypeRequestGetCredentials as jest.Mock).mockResolvedValue({
        credentials: { username: "é", password: "🔑" },
      });

      await pressShortcut();

      expect((autotype.executeAutotype as jest.Mock).mock.calls[0][1]).toHaveLength(4);
    });

    it("releases the keys of the shortcut that was pressed", async () => {
      service.setAutotypeKeyboardShortcut(["Super", "K"]);

      await pressShortcut();

      expect(autotype.executeAutotype).toHaveBeenCalledWith(focusedApp, expect.anything(), [
        "Super",
        "K",
      ]);
    });

    it("asks render for the credentials with only the app's name and path, with a timeout", async () => {
      await pressShortcut();

      expect(AbortSignal.timeout).toHaveBeenCalledWith(GET_CREDENTIALS_TIMEOUT_MS);
      expect(autotypeRequestGetCredentials).toHaveBeenCalledWith(
        mockIpcClient,
        { name: focusedApp.name, path: focusedApp.path },
        timeoutSignal,
      );
    });

    it("zero-fills the typed characters after typing", async () => {
      await pressShortcut();

      const typed: number[] = (autotype.executeAutotype as jest.Mock).mock.calls[0][1];
      expect(typed.length).toBeGreaterThan(0);
      expect(typed.every((code) => code === 0)).toBe(true);
    });

    it("zero-fills the typed characters when typing is refused", async () => {
      (autotype.executeAutotype as jest.Mock).mockRejectedValue(
        new Error("active application changed since verification; cancelling."),
      );

      await pressShortcut();

      const typed: number[] = (autotype.executeAutotype as jest.Mock).mock.calls[0][1];
      expect(typed.every((code) => code === 0)).toBe(true);
    });

    it("types nothing and doesn't ask render when the focused app can't be read, such as Bitwarden itself", async () => {
      (autotype.getActiveApp as jest.Mock).mockRejectedValue(
        new Error("active window is not a pairable app"),
      );

      await pressShortcut();

      expect(autotypeRequestGetCredentials).not.toHaveBeenCalled();
      expect(autotype.executeAutotype).not.toHaveBeenCalled();
    });

    it("types nothing when render has no login for the focused app", async () => {
      (autotypeRequestGetCredentials as jest.Mock).mockResolvedValue({ credentials: undefined });

      await pressShortcut();

      expect(autotype.executeAutotype).not.toHaveBeenCalled();
    });

    it("types nothing and logs an error when render doesn't answer in time", async () => {
      const error = new Error("The operation timed out.");
      (autotypeRequestGetCredentials as jest.Mock).mockRejectedValue(error);

      await pressShortcut();

      expect(autotype.executeAutotype).not.toHaveBeenCalled();
      expect(mockLogService.error).toHaveBeenCalledWith(
        "Failed to get the Autotype credentials from the render process.",
        error,
      );
    });

    it("ignores presses while a run is in progress, and runs again once it's done", async () => {
      let answer!: (response: unknown) => void;
      (autotypeRequestGetCredentials as jest.Mock).mockImplementationOnce(
        () => new Promise((resolve) => (answer = resolve)),
      );
      service.setAutotypeEnabled(true);

      shortcutCallback()();
      await flush();
      shortcutCallback()(); // while the first run waits for render
      await flush();
      answer({ credentials: { username: "user", password: "pw" } });
      await flush();

      expect(autotype.getActiveApp).toHaveBeenCalledTimes(1);
      expect(autotype.executeAutotype).toHaveBeenCalledTimes(1);

      shortcutCallback()();
      await flush();

      expect(autotype.executeAutotype).toHaveBeenCalledTimes(2);
    });

    it.each([
      [
        "the focused app can't be read",
        () =>
          (autotype.getActiveApp as jest.Mock).mockRejectedValueOnce(
            new Error("no foreground window"),
          ),
      ],
      [
        "render doesn't answer",
        () =>
          (autotypeRequestGetCredentials as jest.Mock).mockRejectedValueOnce(
            new Error("timed out"),
          ),
      ],
      [
        "typing is refused",
        () => (autotype.executeAutotype as jest.Mock).mockRejectedValueOnce(new Error("refused")),
      ],
    ])("runs again on the next press after %s", async (_, failOnce) => {
      failOnce();
      await pressShortcut();

      shortcutCallback()();
      await flush();

      expect(autotype.executeAutotype).toHaveBeenLastCalledWith(
        focusedApp,
        expect.any(Array),
        DEFAULT_KEYBOARD_SHORTCUT,
      );
    });

    it.each([
      ["missing", () => (mockWindowMain.win = null)],
      ["destroyed", () => (mockWindowMain.win.isDestroyed as jest.Mock).mockReturnValue(true)],
    ])("does nothing when the main window is %s", async (_, arrange) => {
      service.setAutotypeEnabled(true);
      arrange();

      shortcutCallback()();
      await flush();

      expect(autotype.getActiveApp).not.toHaveBeenCalled();
      expect(mockLogService.debug).toHaveBeenCalledWith(
        "[Autotype] shortcut: pressed, but the main window doesn't exist",
      );
    });

    it("never logs the focused app or the credentials", async () => {
      const secrets = {
        name: "Jane's Secret App",
        path: "C:\\Users\\Jane\\Secret\\secret.exe",
        username: "jane-username-7f3a",
        password: "jane-password-9c2e",
      };
      (autotype.getActiveApp as jest.Mock).mockResolvedValue({
        ...focusedApp,
        name: secrets.name,
        path: secrets.path,
      });
      (autotypeRequestGetCredentials as jest.Mock).mockResolvedValue({
        credentials: { username: secrets.username, password: secrets.password },
      });

      await pressShortcut();
      (autotype.executeAutotype as jest.Mock).mockRejectedValue(new Error("refused"));
      shortcutCallback()();
      await flush();

      expect(mockLogService.debug).toHaveBeenCalledWith(
        expect.stringContaining("[Autotype] shortcut: same app still focused, typed"),
      );
      for (const method of [mockLogService.info, mockLogService.warning, mockLogService.error]) {
        expect(method).not.toHaveBeenCalledWith(expect.stringContaining("[Autotype]"));
      }
      const logged = JSON.stringify([
        mockLogService.debug.mock.calls,
        mockLogService.info.mock.calls,
        mockLogService.warning.mock.calls,
        mockLogService.error.mock.calls,
      ]);
      for (const value of [...Object.values(secrets), "Jane"]) {
        expect(logged).not.toContain(value);
      }
    });
  });

  describe("when the main window's renderer goes away", () => {
    beforeEach(async () => {
      await service.init();
      service.setAutotypeEnabled(true);
    });

    it("unregisters the shortcut when the main window's renderer is gone", () => {
      appHandler("render-process-gone")({}, mockWindowMain.win.webContents, {});

      expect(globalShortcut.unregister).toHaveBeenCalledWith(defaultShortcut);
    });

    it("ignores another window's renderer", () => {
      appHandler("render-process-gone")({}, fakeWindow().webContents, {});

      expect(globalShortcut.unregister).not.toHaveBeenCalled();
    });

    it("unregisters the shortcut when the main window closes", () => {
      const mainWindow = mockWindowMain.win;
      appHandler("browser-window-created")({}, mainWindow);

      mainWindow.emit("closed");

      expect(globalShortcut.unregister).toHaveBeenCalledWith(defaultShortcut);
    });

    it("ignores another window closing", () => {
      const otherWindow = fakeWindow();
      appHandler("browser-window-created")({}, otherWindow);

      otherWindow.emit("closed");

      expect(globalShortcut.unregister).not.toHaveBeenCalled();
    });

    it("ignores an old main window closing after it was replaced", () => {
      const oldWindow = mockWindowMain.win;
      appHandler("browser-window-created")({}, oldWindow);
      mockWindowMain.win = fakeWindow();

      oldWindow.emit("closed");

      expect(globalShortcut.unregister).not.toHaveBeenCalled();
    });
  });

  describe("disableAutotype and dispose", () => {
    it.each(["disableAutotype", "dispose"] as const)(
      "%s unregisters the shortcut this service registered",
      (method) => {
        service.setAutotypeEnabled(true);

        service[method]();

        expect(globalShortcut.unregister).toHaveBeenCalledWith(defaultShortcut);
      },
    );

    it("does nothing when nothing is registered", () => {
      expect(() => service.dispose()).not.toThrow();

      expect(globalShortcut.unregister).not.toHaveBeenCalled();
    });
  });

  describe("dev logs", () => {
    it("logs each step through debug only, so they only appear in dev builds", async () => {
      await service.init();
      service.setAutotypeKeyboardShortcut(["Super", "K"]);
      service.setAutotypeEnabled(true);
      shortcutCallback()();
      service.setAutotypeKeyboardShortcut(["Shift", "1"]);
      service.setAutotypeEnabled(false);

      expect(mockLogService.debug).toHaveBeenCalledWith(
        expect.stringContaining("[Autotype] shortcut:"),
      );
      for (const method of [mockLogService.info, mockLogService.warning, mockLogService.error]) {
        expect(method).not.toHaveBeenCalledWith(expect.stringContaining("[Autotype]"));
      }
    });
  });
});
