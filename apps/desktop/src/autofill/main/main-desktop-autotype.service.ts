import { app, globalShortcut } from "electron";

import { IpcService } from "@bitwarden/common/platform/ipc";
import { autotype } from "@bitwarden/desktop-napi";
import { LogService } from "@bitwarden/logging";
import {
  AutotypeCredentials,
  AutotypeDriver,
  AutotypeRunningApp,
  autotypeRequestGetCredentials,
  registerAutotypeHandlers,
} from "@bitwarden/sdk-internal";

import { isWindows } from "../../main/platform-utils.main";
import { WindowMain } from "../../main/window.main";
import { AutotypeKeyboardShortcut } from "../models/main-autotype-keyboard-shortcut";

/**
 * How long to wait for the render process to answer with the credentials to type, after the
 * shortcut is pressed.
 *
 * - Typing long after the press would surprise the user, who may have moved on, so the wait is
 *   short. The render process answers from the unlocked vault, so a normal answer is fast.
 * - The SDK request has no timeout of its own. Without one, a render process that never answers
 *   would leave the run open, and every later press would be ignored (see `autotypeRunning`).
 * - When the time runs out, nothing is typed. Right after unlocking a large vault, the first press
 *   can run out of time while the vault is decrypted. The next press works.
 */
export const GET_CREDENTIALS_TIMEOUT_MS = 2_000;

// The Tab key's UTF-16 code unit, typed between the username and the password
const TAB = 0x09;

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

  /**
   * Whether Autotype is running for a shortcut press. Presses while it runs are ignored: a second
   * run would type the credentials a second time, into whatever has focus by then.
   */
  private autotypeRunning = false;

  /** Counts shortcut presses, so the dev logs of one press can be told apart from the next */
  private runs = 0;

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
    const registered = globalShortcut.register(accelerator, () =>
      this.onShortcutPressed(keyboardShortcut.getArrayFormat()),
    );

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

  // `shortcutKeys` are the keys of the shortcut that was pressed. They're released before typing,
  // so they don't combine with the typed text.
  private onShortcutPressed(shortcutKeys: string[]) {
    if (this.windowMain.win == null || this.windowMain.win.isDestroyed()) {
      this.logService.debug("[Autotype] shortcut: pressed, but the main window doesn't exist");
      return;
    }

    const run = ++this.runs;
    if (this.autotypeRunning) {
      this.logService.debug(
        `[Autotype] shortcut: pressed while a run is in progress, ignored (run ${run})`,
      );
      return;
    }

    this.autotypeRunning = true;
    void this.runAutotype(run, shortcutKeys).finally(() => {
      this.autotypeRunning = false;
    });
  }

  /**
   * Types the credentials of the login paired with the focused app into it:
   *
   * 1. Reads the focused app. This fails when Bitwarden itself is focused, because the Rust code
   *    never treats Bitwarden as an app that can be paired.
   * 2. Asks the render process for the credentials, over encrypted IPC. It only sends the app's
   *    name and path: the window handle and process ID stay here.
   * 3. Types `username`, Tab, `password`. `executeAutotype` first checks that the same app is
   *    still focused (same window, process, name and path), and types nothing if it isn't. That
   *    check is what PM-38968 asks for.
   *
   * Nothing is shown to the user when nothing is typed. Never throws. The logs never contain the
   * app's name or path, or the credentials.
   */
  private async runAutotype(run: number, shortcutKeys: string[]): Promise<void> {
    const start = Date.now();
    this.logService.debug(`[Autotype] shortcut: pressed (run ${run})`);

    let input: number[] | undefined;
    try {
      let focusedApp: autotype.ActiveApp;
      try {
        focusedApp = await autotype.getActiveApp();
      } catch (error: unknown) {
        // Expected when nothing that can be paired is focused, such as Bitwarden itself. The
        // error text is fixed by the Rust code and never names the app.
        this.logService.debug(
          `[Autotype] shortcut: the focused app couldn't be read (${errorText(error)}), nothing typed (run ${run})`,
        );
        return;
      }
      this.logService.debug(
        `[Autotype] shortcut: focused app read in ${Date.now() - start} ms, asking render for credentials (run ${run})`,
      );

      const credentials = await this.requestCredentials(focusedApp, run);
      if (credentials == null) {
        return;
      }

      // TODO: show the confirmation dialog first, when it should be shown (PM-38917)
      input = toTypedInput(credentials);
      const typingStart = Date.now();
      try {
        await autotype.executeAutotype(focusedApp, input, shortcutKeys);
      } catch (error: unknown) {
        // The Rust code logs the reason, without the app's name or path, outside dev builds too
        this.logService.debug(
          `[Autotype] shortcut: nothing typed: ${errorText(error)} (run ${run})`,
        );
        return;
      }
      this.logService.debug(
        `[Autotype] shortcut: same app still focused, typed in ${Date.now() - typingStart} ms (run ${run})`,
      );
    } finally {
      // The credentials' strings can't be cleared, but their typed copy can
      input?.fill(0);
      this.logService.debug(`[Autotype] shortcut: done in ${Date.now() - start} ms (run ${run})`);
    }
  }

  // Asks the render process for the credentials to type into the focused app. Returns `undefined`
  // when it has none, or doesn't answer within `GET_CREDENTIALS_TIMEOUT_MS`.
  private async requestCredentials(
    focusedApp: autotype.ActiveApp,
    run: number,
  ): Promise<AutotypeCredentials | undefined> {
    const start = Date.now();

    try {
      const { credentials } = await autotypeRequestGetCredentials(
        this.ipcService.client,
        { name: focusedApp.name, path: focusedApp.path },
        AbortSignal.timeout(GET_CREDENTIALS_TIMEOUT_MS),
      );
      this.logService.debug(
        credentials == null
          ? `[Autotype] shortcut: render found no login for this app in ${Date.now() - start} ms, nothing typed (run ${run})`
          : `[Autotype] shortcut: render answered with credentials in ${Date.now() - start} ms (run ${run})`,
      );
      return credentials;
    } catch (error: unknown) {
      this.logService.error(
        "Failed to get the Autotype credentials from the render process.",
        error,
      );
      this.logService.debug(
        `[Autotype] shortcut: no answer from render after ${Date.now() - start} ms, nothing typed (run ${run})`,
      );
      return undefined;
    }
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

/**
 * The UTF-16 code units of `username`, Tab, `password`, the way `executeAutotype` types them. No
 * Enter follows: the user submits.
 *
 * Built straight into an array, without joining the strings first, so the only copy of the
 * credentials made here is one that can be zero-filled after typing.
 */
function toTypedInput({ username, password }: AutotypeCredentials): number[] {
  const input: number[] = [];
  for (let i = 0; i < username.length; i++) {
    input.push(username.charCodeAt(i));
  }
  input.push(TAB);
  for (let i = 0; i < password.length; i++) {
    input.push(password.charCodeAt(i));
  }
  return input;
}

// An error's message, for the dev logs. Only used for errors from the Rust code, whose messages
// never contain an app's name or path, or the typed text.
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
