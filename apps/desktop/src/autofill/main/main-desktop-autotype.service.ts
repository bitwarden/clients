import { app, globalShortcut } from "electron";

import { IpcService } from "@bitwarden/common/platform/ipc";
import { autotype } from "@bitwarden/desktop-napi";
import { LogService } from "@bitwarden/logging";
import {
  AutotypeDriver,
  AutotypeRunningApp,
  registerAutotypeHandlers,
} from "@bitwarden/sdk-internal";

import { isWindows } from "../../main/platform-utils.main";
import { WindowMain } from "../../main/window.main";
import { AutotypeKeyboardShortcut } from "../models/main-autotype-keyboard-shortcut";

/**
 * SDK driver for the Autotype IPC channels. This is responsible for answering the render
 * process's Autotype requests, received over encrypted IPC, in the main process.
 *
 * The method names are snake_case because they implement the SDK's `AutotypeDriver` interface.
 */
class MainAutotypeDriver implements AutotypeDriver {
  constructor(private autotypeService: MainDesktopAutotypeService) {}

  async set_autotype_enabled(enabled: boolean): Promise<boolean> {
    return this.autotypeService.setAutotypeEnabled(enabled);
  }

  async set_autotype_keyboard_shortcut(shortcut: string[]): Promise<boolean> {
    return this.autotypeService.setAutotypeKeyboardShortcut(shortcut);
  }

  async list_running_apps(): Promise<AutotypeRunningApp[]> {
    return await this.autotypeService.listRunningApps();
  }
}

export class MainDesktopAutotypeService {
  /**
   * The shortcut to register when the render process turns Autotype on. `null` after the render
   * process sent an invalid shortcut, so a later "on" can't register the shortcut from before,
   * which can belong to another account.
   */
  private autotypeKeyboardShortcut: AutotypeKeyboardShortcut | null;

  /**
   * The shortcut this service registered with the operating system, in Electron's format, or
   * `null` while Autotype is off.
   *
   * Only this shortcut is ever unregistered. The Autotype MVP registers the same default shortcut
   * in this process, and `globalShortcut.isRegistered` can't tell which service registered it.
   */
  private registeredShortcut: string | null = null;

  constructor(
    private logService: LogService,
    private windowMain: WindowMain,
    private ipcService: IpcService,
  ) {
    this.autotypeKeyboardShortcut = new AutotypeKeyboardShortcut();
  }

  // Registers the handlers that answer the render process's Autotype requests, and starts
  // watching the main window. Must be called after the IPC service is initialized, and before
  // the main window is created.
  async init() {
    this.releaseShortcutWhenRendererIsGone();

    try {
      await registerAutotypeHandlers(this.ipcService.client, new MainAutotypeDriver(this));
    } catch (e) {
      this.logService.error("Failed to register the Autotype IPC handlers.", e);
    }
  }

  // Lists the running apps that can be paired with a login, sorted by name.
  // Returns:
  //   - An empty list on platforms other than Windows, or if the apps can't be listed
  // The apps' names and paths can include the user's name, so they must never be logged.
  async listRunningApps(): Promise<AutotypeRunningApp[]> {
    try {
      return await autotype.getRunningApps();
    } catch (e) {
      this.logService.error("Failed to list the running apps for Autotype.", e);
      return [];
    }
  }

  /**
   * Turns Autotype on or off, as requested by the render process. On registers the current
   * shortcut with the operating system. Off unregisters it.
   *
   * @returns whether the requested state is now in effect. Turning on fails without a valid
   * shortcut, or when another app already holds the key combination. Always `false` on platforms
   * other than Windows, where nothing is changed.
   */
  setAutotypeEnabled(enabled: boolean): boolean {
    if (!isWindows()) {
      this.logService.debug(
        "[Autotype] shortcut: not on Windows, so turning Autotype on or off was ignored",
      );
      return false;
    }

    if (!enabled) {
      this.unregisterShortcut();
      return true;
    }

    if (this.autotypeKeyboardShortcut == null) {
      this.logService.debug("[Autotype] shortcut: can't turn on without a valid shortcut");
      return false;
    }

    if (this.registeredShortcut === this.autotypeKeyboardShortcut.getElectronFormat()) {
      return true;
    }

    // Normally nothing is registered here. If something is, it's not the current shortcut.
    this.unregisterShortcut();
    return this.registerShortcut(this.autotypeKeyboardShortcut);
  }

  /**
   * Sets the shortcut to use, as requested by the render process. While Autotype is on, the
   * registration moves to the new shortcut.
   *
   * An invalid shortcut turns Autotype off and is not kept, so a later "on" fails instead of
   * registering the shortcut from before.
   *
   * @returns whether the shortcut was set, and, while on, registered. Always `false` on platforms
   * other than Windows, where nothing is changed.
   */
  setAutotypeKeyboardShortcut(shortcut: string[]): boolean {
    if (!isWindows()) {
      this.logService.debug("[Autotype] shortcut: not on Windows, so the new shortcut was ignored");
      return false;
    }

    const keyboardShortcut = new AutotypeKeyboardShortcut();
    if (!keyboardShortcut.set(shortcut)) {
      this.logService.debug("[Autotype] shortcut: the new shortcut is invalid, so none is kept");
      this.autotypeKeyboardShortcut = null;
      this.unregisterShortcut();
      return false;
    }

    this.autotypeKeyboardShortcut = keyboardShortcut;
    this.logService.debug(`[Autotype] shortcut: set to ${keyboardShortcut.getElectronFormat()}`);

    const on = this.registeredShortcut != null;
    if (!on || this.registeredShortcut === keyboardShortcut.getElectronFormat()) {
      return true;
    }

    this.unregisterShortcut();
    return this.registerShortcut(keyboardShortcut);
  }

  // Disabling Autotype unregisters the shortcut this service registered, if any
  disableAutotype() {
    this.unregisterShortcut();
  }

  dispose() {
    this.disableAutotype();
  }

  // Registers the shortcut with the operating system. Returns whether it worked.
  private registerShortcut(keyboardShortcut: AutotypeKeyboardShortcut): boolean {
    const accelerator = keyboardShortcut.getElectronFormat();
    const registered = globalShortcut.register(accelerator, () => this.onShortcutPressed());

    if (!registered) {
      // Usually another app already holds this key combination
      this.logService.error("Failed to register the Autotype keyboard shortcut.");
      this.logService.debug(`[Autotype] shortcut: ${accelerator} couldn't be registered`);
      return false;
    }

    this.registeredShortcut = accelerator;
    this.logService.debug(`[Autotype] shortcut: ${accelerator} registered`);
    return true;
  }

  // Unregisters the shortcut this service registered, if any
  private unregisterShortcut() {
    if (this.registeredShortcut == null) {
      return;
    }

    globalShortcut.unregister(this.registeredShortcut);
    this.logService.debug(`[Autotype] shortcut: ${this.registeredShortcut} unregistered`);
    this.registeredShortcut = null;
  }

  private onShortcutPressed() {
    if (this.windowMain.win == null || this.windowMain.win.isDestroyed()) {
      this.logService.debug("[Autotype] shortcut: pressed, but the main window doesn't exist");
      return;
    }

    // TODO: run Autotype for the focused app (PM-38921):
    //   - Get the focused app's name and path, and ask the render process for its credentials
    //     over encrypted IPC.
    //   - Type them with `execute_autotype`, which first checks that the same app is still
    //     focused (PM-38968).
    //   - Show the confirmation dialog, if it should be shown (PM-38917).
    this.logService.debug("[Autotype] shortcut: pressed. Autotype itself comes in PM-38921");
  }

  /**
   * The render process can't send "off" once its renderer is gone, so the shortcut is released
   * here when the main window's renderer crashes or the main window closes. A reload needs
   * nothing: the render process sends "off" first when it starts again.
   *
   * `WindowMain` can replace its window, so every window is watched, and each event is checked
   * against the main window at that moment.
   */
  private releaseShortcutWhenRendererIsGone() {
    app.on("render-process-gone", (_event, webContents) => {
      const mainWindow = this.windowMain.win;
      if (
        mainWindow != null &&
        !mainWindow.isDestroyed() &&
        webContents === mainWindow.webContents
      ) {
        this.logService.debug("[Autotype] shortcut: the main window's renderer is gone");
        this.disableAutotype();
      }
    });

    app.on("browser-window-created", (_event, window) => {
      // This runs before `WindowMain` forgets the window on "closed", so a closing main window is
      // still `windowMain.win` here
      window.once("closed", () => {
        if (window === this.windowMain.win) {
          this.logService.debug("[Autotype] shortcut: the main window closed");
          this.disableAutotype();
        }
      });
    });
  }
}
