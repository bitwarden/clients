// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import * as fs from "fs";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import * as path from "path";
import * as url from "url";

import { app, BrowserWindow, ipcMain, nativeTheme, screen, session, protocol, net } from "electron";
import { concatMap, firstValueFrom, pairwise } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { AbstractStorageService } from "@bitwarden/common/platform/abstractions/storage.service";
import { ThemeTypes, Theme } from "@bitwarden/common/platform/enums";
import { UrlType } from "@bitwarden/common/platform/misc/safe-urls";
import { processisolations } from "@bitwarden/desktop-napi";
import { BiometricStateService } from "@bitwarden/key-management";

import { SafeShell } from "../platform/main/safe-shell.main";
import { WindowState } from "../platform/models/domain/window-state";
import { applyMainWindowStyles, applyPopupModalStyles } from "../platform/popup-modal-styles";
import { RENDERER_READY_CHANNEL } from "../platform/renderer-ready";
import { DesktopSettingsService } from "../platform/services/desktop-settings.service";
import { cleanUserAgent, DEV_ICON_FILE, isDev } from "../utils";

import {
  isFlatpak,
  isLinux,
  isMac,
  isMacAppStore,
  isWindows,
  SNAP_STORE_NAMES,
  SNAP_MOUNT_DIRS,
} from "./platform-utils.main";
import { resolveProtocolPath } from "./protocol";

/** How long a recreated renderer gets to report itself ready before main sends anyway. */
const RENDERER_READY_TIMEOUT_MS = 10_000;

// customFileOrigin = `${customFileScheme}://${customFileHost}`
const customFileScheme = "bw-desktop-file";
const customFileHost = "bundle";

protocol.registerSchemesAsPrivileged([
  {
    scheme: customFileScheme,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
    },
  },
]);

const mainWindowSizeKey = "mainWindowSize";
const WindowEventHandlingDelay = 100;

/**
 * Every path prefix a Bitwarden snap's real binary can sit under — one per snap name per snapd
 * mount root, e.g. `/snap/bitwarden/` and `/var/lib/snapd/snap/bitwarden-beta/`. See
 * {@link SNAP_MOUNT_DIRS} for why there is more than one root.
 *
 * The trailing slash matters: without it, `bitwarden` would also match a hypothetical
 * `bitwarden-evil` snap. (The cgroup check below guards the same edge with `(?![\w-])`.)
 */
const SNAP_EXEC_PATH_PREFIXES = SNAP_MOUNT_DIRS.flatMap((dir) =>
  SNAP_STORE_NAMES.map((name) => `${dir}/${name}/`),
);

/**
 * Whether this process is *actually running inside* snap's strict confinement sandbox.
 *
 * Distinct from `isSnapStore()` in ./platform-utils.main, which answers "was this build
 * installed from the Snap Store?" by reading the `SNAP` / `SNAP_NAME` env vars. Env vars are
 * attacker-controlled and leak into child processes, so `isSnapStore()` can be made to return
 * `true` for a process that is not confined at all.
 *
 * This function instead uses two signals a caller cannot set from the environment:
 * `process.execPath` (the real binary path, under the snap's read-only mount) and the snap
 * cgroup snapd places the process in. Prefer it over `isSnapStore()` for any decision that
 * must not be spoofable — notably whether to enable process isolation, which breaks the
 * xdg-desktop-portal file picker under confinement.
 *
 * Unconfirmed detection returns `false` (treated as not-snap), so isolation is applied rather
 * than skipped.
 *
 * Lives here rather than alongside `isSnapStore()` because reading the cgroup needs `fs`, and
 * platform-utils.main is bundled into the sandboxed preload where Node builtins fail to load.
 */
export function isConfinedSnap() {
  if (!isLinux()) {
    return false;
  }

  // Is the running binary under one of our snaps' read-only mounts? execPath is the real,
  // canonicalized path of the current executable, so — unlike SNAP / SNAP_NAME — nothing in the
  // caller's environment can fake it.
  if (!SNAP_EXEC_PATH_PREFIXES.some((prefix) => process.execPath.startsWith(prefix))) {
    return false;
  }
  try {
    const cgroup = fs.readFileSync("/proc/self/cgroup", "utf8");
    const CONFINED_SNAP_CGROUP = new RegExp(`snap\\.(${SNAP_STORE_NAMES.join("|")})(?![\\w-])`);
    return CONFINED_SNAP_CGROUP.test(cgroup);
  } catch {
    return false; // can't confirm -> treat as not-snap -> isolate
  }
}

/**
 * Whether file dialogs must avoid xdg-desktop-portal on this build.
 *
 * Chromium's Linux file dialogs go through the portal, and the portal identifies a caller by
 * opening `/proc/<pid>/root`. Process isolation (`PR_SET_DUMPABLE=0`, applied in
 * {@link WindowMain.init}) makes that path root-only, so the portal refuses every FileChooser
 * request with `AccessDenied` and Chromium cancels silently: no attachment, import, export or
 * download dialog ever appears. Upstream considers the refusal correct
 * (https://github.com/flatpak/xdg-desktop-portal/issues/1490), so the app avoids the portal
 * instead and lets Chromium use its toolkit (GTK, or kdialog on KDE) dialogs.
 *
 * True for the builds that are isolated and can show a toolkit dialog themselves: deb, rpm,
 * AppImage, tar.gz and distro packages. Snap is never isolated, so its portal dialogs work.
 * Flatpak needs the portal to reach files outside its sandbox, and its portal calls succeed
 * because Flatpak's D-Bus proxy identifies the app on its behalf.
 */
export function shouldBypassXdgPortalFileDialogs(): boolean {
  return isLinux() && !isConfinedSnap() && !isFlatpak();
}

/**
 * Value for Chromium's `--xdg-portal-required-version` switch. No portal reports this version,
 * so Chromium never picks the portal and falls back to its toolkit file dialogs.
 */
export const XDG_PORTAL_BYPASS_REQUIRED_VERSION = "999";

export class WindowMain {
  win: BrowserWindow;
  isQuitting = false;
  isClosing = false;
  private isReloading = false;
  // Settles once the first window exists. A reopen during startup must not create a second one.
  private startup: Promise<void> = Promise.resolve();
  /** The in-flight ensureRenderer, so concurrent callers share one window. */
  private ensuringRenderer?: Promise<void>;

  private windowStateChangeTimer: NodeJS.Timeout;
  private windowStates: { [key: string]: WindowState } = {};
  private enableAlwaysOnTop = false;
  private enableRendererProcessForceCrashReload = true;
  session: Electron.Session;

  readonly defaultWidth = 950;
  readonly defaultHeight = 790;

  constructor(
    private biometricStateService: BiometricStateService,
    private logService: LogService,
    private storageService: AbstractStorageService,
    private desktopSettingsService: DesktopSettingsService,
    private shell: SafeShell,
    private argvCallback: (argv: string[]) => void = null,
    private createWindowCallback: (win: BrowserWindow) => void,
    private focusWindowCallback: () => Promise<void> | void = null,
  ) {}

  init(show: boolean = true): Promise<any> {
    // Perform a hard reload of the render process by crashing it. This is suboptimal but ensures that all memory gets
    // cleared, as the process itself will be completely garbage collected.
    ipcMain.on("reload-process", async () => {
      // LockService can fire reload-process concurrently for each user account.
      // Skip duplicates so we don't race the crash + reload sequence with itself.
      if (this.isReloading) {
        this.logService.info("Reload already in progress, skipping duplicate request");
        return;
      }
      this.isReloading = true;
      try {
        this.logService.info("Reloading render process");
        // User might have changed theme, ensure the window is updated.
        const backgroundColor = await this.getBackgroundColor();
        await this.withWindow(async (win) => {
          win.setBackgroundColor(backgroundColor);

          // By default some linux distro collect core dumps on crashes which gets written to disk.
          if (this.enableRendererProcessForceCrashReload) {
            // A window closed mid-crash never emits render-process-gone, so also stop on destroyed.
            const crashWait = new AbortController();
            const crashEvent = Promise.race([
              once(win.webContents, "render-process-gone", { signal: crashWait.signal }),
              once(win.webContents, "destroyed", { signal: crashWait.signal }),
            ]);
            win.webContents.forcefullyCrashRenderer();

            // Ensure we abort the listeners that didn't fire to avoid leaving them hanging.
            try {
              await crashEvent;
            } finally {
              crashWait.abort();
            }

            // Workaround for electron/electron#48661: yielding one event-loop tick
            // before reloading lets the crashed renderer fully tear down so the
            // subsequent reloadIgnoringCache() reliably spawns a new renderer.
            await new Promise((resolve) => setImmediate(resolve));
          }

          if (!win.isDestroyed()) {
            win.webContents.reloadIgnoringCache();
          }
        });
        // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
        // eslint-disable-next-line @typescript-eslint/no-floating-promises
        this.session.clearCache();
        this.logService.info("Render process reloaded");
      } finally {
        this.isReloading = false;
      }
    });

    ipcMain.on("window-focus", () => {
      this.withWindow((win) => {
        win.show();
        win.focus();
      });
    });

    ipcMain.on("window-hide", () => {
      this.withWindow((win) => {
        if (isWindows()) {
          // On windows, to return focus we need minimize
          win.minimize();
        } else {
          win.hide();
        }
      });
    });

    this.desktopSettingsService.modalMode$
      .pipe(
        pairwise(),
        concatMap(async ([lastValue, newValue]) => {
          this.withWindow((win) => {
            if (lastValue.isModalModeActive && !newValue.isModalModeActive) {
              // Reset the window state to the main window state
              applyMainWindowStyles(win, this.windowStates[mainWindowSizeKey]);
              // Because modal is used in front of another app, UX wise it makes sense to hide the main window when leaving modal mode.
              win.hide();
            } else if (newValue.isModalModeActive) {
              // Apply the popup modal styles
              this.logService.info("Applying popup modal styles", newValue.modalPosition);
              applyPopupModalStyles(win, newValue.showTrafficButtons, newValue.modalPosition);
              win.show();
            }
          });
        }),
      )
      .subscribe();

    this.desktopSettingsService.preventScreenshots$.subscribe((prevent) => {
      this.withWindow((win) => win.setContentProtection(prevent));
    });

    return new Promise<void>((resolve, reject) => {
      try {
        // Main takes the single-instance lock before anything else, so only the running
        // instance gets here.
        if (!isMacAppStore()) {
          app.on("second-instance", async (event, argv, workingDirectory) => {
            // Someone tried to run a second instance (e.g. launching from the desktop
            // icon or terminal while already running). Always bring us to the foreground.
            await this.startup;
            if (this.focusWindowCallback != null) {
              void this.focusWindowCallback();
            } else {
              this.withWindow((win) => {
                if (win.isMinimized() || !win.isVisible()) {
                  win.show();
                }
                win.focus();
              });
            }
            if (isWindows() || isLinux()) {
              if (this.argvCallback != null) {
                this.argvCallback(argv);
              }
            }
          });
        }

        // This method will be called when Electron is shutting
        // down the application.
        app.on("before-quit", async () => {
          // Set before awaiting. The tray's close handler reads it synchronously.
          this.isQuitting = true;
          // Allow biometric to auto-prompt on reload
          await this.biometricStateService.resetAllPromptCancelled();
        });

        // This method will be called when Electron has finished
        // initialization and is ready to create browser windows.
        // Some APIs can only be used after this event occurs.
        // `whenReady()` also covers callers that run after the `ready` event has already fired.
        this.startup = app.whenReady().then(async () => {
          this.session = session.fromPartition("persist:bitwarden");
          this.setupAppProtocol();

          if (!isDev()) {
            // Isolation stops xdg-desktop-portal from identifying this process
            // (https://github.com/flatpak/xdg-desktop-portal/issues/785). Snap depends on the
            // portal, so it stays dumpable; the other Linux builds keep isolation and bypass the
            // portal for file dialogs instead, see shouldBypassXdgPortalFileDialogs().
            if (!isConfinedSnap()) {
              this.logService.info(
                "[Process Isolation] Isolating process from debuggers and memory dumps",
              );
              try {
                await processisolations.isolateProcess();
              } catch (e) {
                this.logService.error("[Process Isolation] Failed to isolate main process", e);
              }
            }

            if (isLinux()) {
              if (await processisolations.isCoreDumpingDisabled()) {
                this.logService.info("Coredumps are disabled in renderer process");
              } else {
                this.enableRendererProcessForceCrashReload = false;
                this.logService.info("Disabling coredumps in main process");
                try {
                  await processisolations.disableCoredumps();
                  this.enableRendererProcessForceCrashReload = true;
                } catch (e) {
                  this.logService.error("Failed to disable coredumps", e);
                }
              }
            }
          }

          await this.createWindow("full-app", show);
          resolve();

          if (this.argvCallback != null) {
            this.argvCallback(process.argv);
          }
        });

        // Quit when all windows are closed.
        app.on("window-all-closed", () => {
          // On OS X it is common for applications and their menu bar
          // to stay active until the user quits explicitly with Cmd + Q
          if (!isMac() || this.isQuitting || isMacAppStore()) {
            app.quit();
          }
        });

        app.on("activate", async () => {
          // On OS X it's common to re-create a window in the app when the
          // dock icon is clicked and there are no other windows open.
          await this.startup;
          if (this.focusWindowCallback != null) {
            await this.focusWindowCallback();
          } else if (this.win == null) {
            await this.createWindow();
          } else {
            // Show the window when clicking on Dock icon
            this.win.show();
          }
        });
      } catch (e) {
        // Catch Error
        // throw e;
        reject(e);
      }
    });
  }

  /// Show the window with main window styles
  show() {
    this.withWindow((win) => {
      applyMainWindowStyles(win, this.windowStates[mainWindowSizeKey]);
      win.show();
    });
  }

  /**
   * Brings the main window to the foreground, recreating it if it was destroyed.
   *
   * A recreated window is shown on `ready-to-show`: showing it right after `createWindow`
   * races the asynchronous `loadURL`, and macOS sometimes drops the activation.
   */
  async ensureRenderer(): Promise<void> {
    // createWindow awaits stored state before it assigns `win`, so without this two overlapping
    // callers would both see no window and each create one.
    this.ensuringRenderer ??= this.ensureRendererOnce().finally(() => {
      this.ensuringRenderer = undefined;
    });

    await this.ensuringRenderer;
  }

  private async ensureRendererOnce(): Promise<void> {
    // A window created during startup must not be created twice.
    await this.startup;

    if (this.win == null || this.win.isDestroyed()) {
      const listening = this.rendererListening();
      await this.createWindow("full-app", false);
      this.showWhenReady(this.win);
      // Creating the window is not enough: a caller that sends as soon as this resolves would
      // have its message dropped by a renderer that has not attached its listener yet.
      await listening;
      return;
    }

    if (this.win.isMinimized()) {
      this.win.restore();
    }
    this.showAndFocus(this.win);
  }

  /**
   * Resolves when the renderer reports that it is listening for messages from main.
   *
   * Resolves anyway after {@link RENDERER_READY_TIMEOUT_MS}: a renderer that never reports is
   * already broken, and blocking every caller forever would make it worse.
   */
  private rendererListening(): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        ipcMain.off(RENDERER_READY_CHANNEL, done);
        resolve();
      };

      const timer = setTimeout(() => {
        this.logService.warning("The renderer never reported itself ready; sending anyway.");
        done();
      }, RENDERER_READY_TIMEOUT_MS);

      ipcMain.on(RENDERER_READY_CHANNEL, done);
    });
  }

  private showWhenReady(win: BrowserWindow) {
    win.once("ready-to-show", () => {
      if (win.isDestroyed()) {
        return;
      }
      this.showAndFocus(win);
    });
  }

  private showAndFocus(win: BrowserWindow): void {
    win.show();
    win.focus();
    if (!isMac()) {
      return;
    }

    // Showing and focusing the window is not enough to raise it above other
    // applications' windows when the app was hidden to the tray (its dock was
    // hidden too). Steal focus to bring it to the foreground. Defer the steal to the
    // next tick so macOS has processed the show()/restore() (and, on the
    // restore-from-tray path, the dock show that precedes it) before we request
    // activation; stealing in the same tick as show() is sometimes dropped.
    setTimeout(() => app.focus({ steal: true }));
  }

  private getWindowUrl(partial: Partial<url.UrlObject> = {}): string {
    // TODO(PM-33211): The custom file scheme only works on servers that support it for CORS (>=2026.3.0).
    // We have it disabled by default until self-hosted users are updated to maintain compatibility.
    // When removing this, remember to disable the [FuseV1Options.GrantFileProtocolExtraPrivileges] fuse in after-pack.js.
    if (process.env.BITWARDEN_USE_CUSTOM_FILE_SCHEME !== "true") {
      return url.format({
        protocol: "file:",
        pathname: path.join(__dirname, "/index.html"),
        slashes: true,
        ...partial,
      });
    }

    return url.format({
      protocol: customFileScheme,
      host: customFileHost,
      pathname: "index.html",
      slashes: true,
      ...partial,
    });
  }

  /**
   * Whether the URL is our own renderer bundle. Accepts both schemes {@link getWindowUrl} can
   * emit (`file:` and `bw-desktop-file:`) so navigation guards need not know the active build mode.
   */
  private isLocalBundleUrl(url: string): boolean {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return false;
    }

    if (parsedUrl.protocol === "file:") {
      // TODO(PM-33211): remove this branch once the custom-scheme cutover lands. An app no longer
      // served over file: would keep only a permissive file: attack surface here.
      //
      // Check the full path, not the filename: file://attacker.com/index.html would pass a suffix test.
      // (Hash/query live outside pathname, so index.html#/passkeys still matches.)
      const bundlePathname = pathToFileURL(path.join(__dirname, "/index.html")).pathname;
      return parsedUrl.host === "" && parsedUrl.pathname === bundlePathname;
    }

    if (parsedUrl.protocol === `${customFileScheme}:`) {
      return parsedUrl.hostname === customFileHost;
    }

    return false;
  }

  // TODO: REMOVE ONCE WE CAN STOP USING FAKE POP UP BTN FROM TRAY
  // Only used for development
  async loadUrl(targetPath: string, modal: boolean = false) {
    if (this.win == null || this.win.isDestroyed()) {
      await this.createWindow("modal-app");
      return;
    }

    const win = this.win;
    await this.desktopSettingsService.setModalMode(modal);
    await win.loadURL(this.getWindowUrl({ hash: targetPath, query: { redirectUrl: targetPath } }), {
      userAgent: cleanUserAgent(win.webContents.userAgent),
    });
    win.once("ready-to-show", () => {
      win.show();
    });
  }

  /**
   * Register a custom bw-desktop-file:// protocol handler to serve the renderer's bundled files following Electron's
   * guidance to use custom schemes for loading local content. Requests to bw-desktop-file://bundle/<path> are
   * resolved against __dirname (the built output directory) and validated to prevent directory traversal.
   *
   * References:
   *  https://www.electronjs.org/docs/latest/tutorial/security#18-avoid-usage-of-the-file-protocol-and-prefer-usage-of-custom-protocols
   *  https://www.electronjs.org/docs/latest/api/protocol#protocolhandlescheme-handler
   */
  private setupAppProtocol() {
    this.session.protocol.handle(customFileScheme, (req) => {
      try {
        const safePath = resolveProtocolPath(req.url, customFileHost, __dirname);
        if (safePath !== null) {
          return net.fetch(pathToFileURL(safePath).toString());
        }
      } catch (e) {
        this.logService.error(`Error handling protocol request for ${req.url}`, e);
      }

      this.logService.error(`Invalid app protocol request: ${req.url}`);
      return new Response("bad", { status: 400, headers: { "content-type": "text/html" } });
    });
  }

  /**
   * Window icon. Only Linux and Windows draw one; macOS uses the bundle/dock icon, which
   * entry.ts badges separately for dev runs.
   */
  private windowIcon(): string | undefined {
    if (isDev()) {
      return path.join(__dirname, "images", DEV_ICON_FILE);
    }

    return isLinux() ? path.join(__dirname, "/images/icon.png") : undefined;
  }

  /**
   * Creates the main window. The template argument is used to determine the styling of the window and what url will be loaded.
   * When the template is "modal-app", the window will be styled as a modal and the passkeys page will be loaded.
   * TODO: We might want to refactor the template argument to accomodate more target pages, e.g. ssh-agent.
   */
  async createWindow(
    template: "full-app" | "modal-app" = "full-app",
    show: boolean = true,
  ): Promise<void> {
    this.windowStates[mainWindowSizeKey] = await this.getWindowState(
      this.defaultWidth,
      this.defaultHeight,
    );
    this.enableAlwaysOnTop = await firstValueFrom(this.desktopSettingsService.alwaysOnTop$);

    // Create the browser window.
    const win = new BrowserWindow({
      width: this.windowStates[mainWindowSizeKey].width,
      height: this.windowStates[mainWindowSizeKey].height,
      minWidth: 600,
      minHeight: 500,
      x: this.windowStates[mainWindowSizeKey].x,
      y: this.windowStates[mainWindowSizeKey].y,
      title: app.name,
      icon: this.windowIcon(),
      titleBarStyle: isMac() ? "hiddenInset" : undefined,
      show: false,
      backgroundColor: await this.getBackgroundColor(),
      alwaysOnTop: this.enableAlwaysOnTop,
      webPreferences: {
        preload: path.join(__dirname, "preload.js"),
        spellcheck: false,
        nodeIntegration: false,
        backgroundThrottling: false,
        contextIsolation: true,
        session: this.session,
        devTools: isDev(),
      },
    });
    this.win = win;

    if (template === "modal-app") {
      applyPopupModalStyles(win);
    } else {
      applyMainWindowStyles(win, this.windowStates[mainWindowSizeKey]);
    }

    win.webContents.on("dom-ready", () => {
      win.webContents.zoomFactor = this.windowStates[mainWindowSizeKey].zoomFactor ?? 1.0;
    });

    // Persist zoom changes from mouse wheel and programmatic zoom operations
    // NOTE: This event does NOT fire for keyboard shortcuts (Ctrl+/-/0, Cmd+/-/0)
    // which are handled by custom menu click handlers in ViewMenu
    // We can't depend on higher level web events (like close) to do this
    // because locking the vault resets window state.
    win.webContents.on("zoom-changed", async () => {
      this.windowStates[mainWindowSizeKey].zoomFactor = win.webContents.zoomFactor;
      await this.desktopSettingsService.setWindow(this.windowStates[mainWindowSizeKey]);
    });

    if (this.windowStates[mainWindowSizeKey].isMaximized) {
      win.maximize();
    }

    if (show) {
      win.show();
    }

    if (template === "full-app") {
      // and load the index.html of the app.
      // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
      void win
        .loadURL(this.getWindowUrl(), {
          userAgent: cleanUserAgent(win.webContents.userAgent),
        })
        .then(() => {
          if (isDev() && !win.isDestroyed()) {
            win.webContents.openDevTools();
          }
        });
    } else {
      // we're in modal mode - load the passkeys page
      await win.loadURL(
        this.getWindowUrl({
          hash: "/passkeys",
          query: {
            redirectUrl: "/passkeys",
          },
        }),
        {
          userAgent: cleanUserAgent(win.webContents.userAgent),
        },
      );
    }

    // Emitted when the window is closed.
    win.on("closed", () => {
      this.isClosing = false;

      // Dereference the window object, usually you would store window
      // in an array if your app supports multi windows, this is the time
      // when you should delete the corresponding element.
      // Another window may have replaced this one in the meantime.
      if (this.win === win) {
        this.win = null;
      }
    });

    win.on("close", async () => {
      this.isClosing = true;
      await this.notifyIfModalWindowClosed(win);
      await this.updateWindowState(mainWindowSizeKey, win);
    });

    win.on("maximize", async () => {
      await this.updateWindowState(mainWindowSizeKey, win);
    });

    win.on("unmaximize", async () => {
      await this.updateWindowState(mainWindowSizeKey, win);
    });

    win.on("resize", () => {
      this.windowStateChangeHandler(mainWindowSizeKey, win);
    });

    win.on("move", () => {
      this.windowStateChangeHandler(mainWindowSizeKey, win);
    });
    win.on("focus", () => {
      win.webContents.send("messagingService", {
        command: "windowIsFocused",
        windowIsFocused: true,
      });
    });

    win.webContents.setWindowOpenHandler(({ url }) => {
      // For security reasons, we redirect all requests to open new windows from the renderer process to the system browser.
      // SafeShell will check the URL against our allowlist and log if an attempt is made to open a URL that isn't considered safe.

      this.logService.debug(`Redirecting link to external browser: ${url}`);
      void this.shell.openExternal(url, UrlType.WebUrl);

      return { action: "deny" };
    });

    // The main window must only ever show the local bundle. Cancelling a
    // foreign navigation stops the preload re-running and re-exposing
    // main functions, like window.ipc, on the attacker's page.
    win.webContents.on("will-navigate", (event, url) => {
      if (!this.isLocalBundleUrl(url)) {
        event.preventDefault();
        void this.shell.openExternal(url, UrlType.WebUrl);
      }
    });

    // Same purpose as above, but for server-issued redirects
    win.webContents.on("will-redirect", (event, url) => {
      if (!this.isLocalBundleUrl(url)) {
        event.preventDefault();
        void this.shell.openExternal(url, UrlType.WebUrl);
      }
    });

    firstValueFrom(this.desktopSettingsService.preventScreenshots$)
      .then((preventScreenshots) => {
        if (!win.isDestroyed()) {
          win.setContentProtection(preventScreenshots);
        }
      })
      .catch((e) => {
        this.logService.error(e);
      });

    if (this.createWindowCallback) {
      this.createWindowCallback(win);
    }
  }

  // Retrieve the background color
  // Resolves background color mismatch when starting the application.
  async getBackgroundColor(): Promise<string> {
    let theme = await this.storageService.get("global_theming_selection");

    if (
      theme == null ||
      !Object.values(ThemeTypes).includes(theme as Theme) ||
      theme === "system"
    ) {
      theme = nativeTheme.shouldUseDarkColors ? "dark" : "light";
    }

    switch (theme) {
      case "light":
        return "#ededed";
      case "dark":
        return "#15181e";
    }
  }

  async toggleAlwaysOnTop() {
    await this.withWindow(async (win) => {
      this.enableAlwaysOnTop = !win.isAlwaysOnTop();
      win.setAlwaysOnTop(this.enableAlwaysOnTop);
      await this.desktopSettingsService.setAlwaysOnTop(this.enableAlwaysOnTop);
    });
  }

  async saveZoomFactor(zoomFactor: number) {
    this.windowStates[mainWindowSizeKey].zoomFactor = zoomFactor;
    await this.desktopSettingsService.setWindow(this.windowStates[mainWindowSizeKey]);
  }

  /** Runs `fn` with the main window, or skips it if the window is gone. */
  withWindow<T>(fn: (win: BrowserWindow) => T): T | undefined {
    if (this.win == null || this.win.isDestroyed()) {
      return undefined;
    }
    return fn(this.win);
  }

  /**
   * Notifies the renderer that the user closed the window while the modal was
   * active, e.g. during a passkey ceremony.
   */
  private async notifyIfModalWindowClosed(win: BrowserWindow) {
    const modalMode = await firstValueFrom(this.desktopSettingsService.modalMode$);
    if (!modalMode?.isModalModeActive || win.isDestroyed()) {
      return;
    }
    win.webContents.send("messagingService", { command: "modalWindowClosed" });
  }

  private windowStateChangeHandler(configKey: string, win: BrowserWindow) {
    global.clearTimeout(this.windowStateChangeTimer);
    this.windowStateChangeTimer = global.setTimeout(async () => {
      await this.updateWindowState(configKey, win);
    }, WindowEventHandlingDelay);
  }

  private async updateWindowState(configKey: string, win: BrowserWindow) {
    if (win == null || win.isDestroyed()) {
      return;
    }

    const modalMode = await firstValueFrom(this.desktopSettingsService.modalMode$);

    if (modalMode.isModalModeActive) {
      return;
    }

    try {
      const bounds = win.getBounds();

      if (this.windowStates[configKey] == null) {
        this.windowStates[configKey] = await firstValueFrom(this.desktopSettingsService.window$);
        if (this.windowStates[configKey] == null) {
          this.windowStates[configKey] = <WindowState>{};
        }
      }

      // We treat fullscreen as maximized (would be even better to store isFullscreen as its own flag).
      this.windowStates[configKey].isMaximized = win.isMaximized() || win.isFullScreen();
      this.windowStates[configKey].displayBounds = screen.getDisplayMatching(bounds).bounds;

      // Maybe store these as well?
      // win.isFocused();
      // win.isVisible();

      if (!win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) {
        this.windowStates[configKey].x = bounds.x;
        this.windowStates[configKey].y = bounds.y;
        this.windowStates[configKey].width = bounds.width;
        this.windowStates[configKey].height = bounds.height;
      }

      if (this.isClosing) {
        this.windowStates[configKey].zoomFactor = win.webContents.zoomFactor;
      }

      await this.desktopSettingsService.setWindow(this.windowStates[configKey]);
    } catch (e) {
      this.logService.error(e);
    }
  }

  private async getWindowState(defaultWidth: number, defaultHeight: number) {
    const state = await firstValueFrom(this.desktopSettingsService.window$);

    const isValid = state != null && (this.stateHasBounds(state) || state.isMaximized);
    let displayBounds: Electron.Rectangle = null;
    if (!isValid) {
      state.width = defaultWidth;
      state.height = defaultHeight;

      displayBounds = screen.getPrimaryDisplay().bounds;
    } else if (this.stateHasBounds(state) && state.displayBounds) {
      // Check if the display where the window was last open is still available
      displayBounds = screen.getDisplayMatching(state.displayBounds).bounds;

      if (
        displayBounds.width !== state.displayBounds.width ||
        displayBounds.height !== state.displayBounds.height ||
        displayBounds.x !== state.displayBounds.x ||
        displayBounds.y !== state.displayBounds.y
      ) {
        displayBounds = screen.getPrimaryDisplay().bounds;
        state.x = displayBounds.x + displayBounds.width / 2 - state.width / 2;
        state.y = displayBounds.y + displayBounds.height / 2 - state.height / 2;
      }
    }

    if (displayBounds != null) {
      if (state.width > displayBounds.width && state.height > displayBounds.height) {
        state.isMaximized = true;
      }

      if (state.width > displayBounds.width) {
        state.width = displayBounds.width - 10;
      }
      if (state.height > displayBounds.height) {
        state.height = displayBounds.height - 10;
      }
    }

    return state;
  }

  private stateHasBounds(state: any): boolean {
    return (
      state != null &&
      Number.isInteger(state.x) &&
      Number.isInteger(state.y) &&
      Number.isInteger(state.width) &&
      state.width > 0 &&
      Number.isInteger(state.height) &&
      state.height > 0
    );
  }
}
