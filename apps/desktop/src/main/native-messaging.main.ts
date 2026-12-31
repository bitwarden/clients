// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { existsSync, promises as fs } from "fs";
import { homedir, userInfo } from "os";
import * as path from "path";

import { ipcMain } from "electron";
import { Subject } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  DesktopIpcPeerClientType,
  IpcClientTypeMessage,
  isIpcClientTypeMessage,
} from "@bitwarden/common/platform/ipc";
import { ipc, windows_registry } from "@bitwarden/desktop-napi";

import { isDev } from "../utils";

import { isWindowsStore } from "./platform-utils.main";
import { WindowMain } from "./window.main";

export class NativeMessagingMain {
  private ipcServer: ipc.NativeIpcServer | null;
  /** Connected clients by id, with the type each announced; `Unknown` until it announces. */
  private clients = new Map<number, DesktopIpcPeerClientType>();

  private _messages$ = new Subject<ipc.IpcMessage>();
  readonly messages$ = this._messages$.asObservable();

  constructor(
    private logService: LogService,
    private windowMain: WindowMain,
    private userPath: string,
    private exePath: string,
    private appPath: string,
  ) {
    ipcMain.handle(
      "nativeMessaging.manifests",
      async (_event: any, options: { create: boolean }) => {
        if (options.create) {
          try {
            await this.generateManifests();
          } catch (e) {
            this.logService.error("Error generating manifests: " + e);
            return e;
          }
        } else {
          try {
            await this.removeManifests();
          } catch (e) {
            this.logService.error("Error removing manifests: " + e);
            return e;
          }
        }
        return null;
      },
    );

    ipcMain.handle(
      "nativeMessaging.ddgManifests",
      async (_event: any, options: { create: boolean }) => {
        if (options.create) {
          try {
            await this.generateDdgManifests();
          } catch (e) {
            this.logService.error("Error generating duckduckgo manifests: " + e);
            return e;
          }
        } else {
          try {
            await this.removeDdgManifests();
          } catch (e) {
            this.logService.error("Error removing duckduckgo manifests: " + e);
            return e;
          }
        }
        return null;
      },
    );
  }

  async listen() {
    if (this.ipcServer) {
      this.ipcServer.stop();
    }
    this.logService.info("Starting native messaging server");
    this.ipcServer = await ipc.NativeIpcServer.listen("bw", (error, msg) => {
      switch (msg.kind) {
        case ipc.IpcMessageType.Connected: {
          const announcement = parseAnnouncement(msg.message);
          const clientType = announcement?.clientType ?? DesktopIpcPeerClientType.Unknown;
          this.clients.set(msg.clientId, clientType);

          // Only the known detail of an untrusted frame is logged.
          this.logService.info(
            `Native messaging client ${msg.clientId} has connected as ${clientType}`,
            { extensionId: announcement?.extensionId },
          );
          break;
        }
        case ipc.IpcMessageType.Disconnected: {
          this.clients.delete(msg.clientId);

          this.logService.info("Native messaging client " + msg.clientId + " has disconnected");
          break;
        }
        case ipc.IpcMessageType.Message:
          try {
            const msgJson = JSON.parse(msg.message);
            this.logService.debug("Native messaging message:", msgJson);
            this._messages$.next(msg);
            this.windowMain.win?.webContents.send("nativeMessaging", msgJson);
          } catch (e) {
            this.logService.warning("Error processing message:", e, msg.message);
          }
          break;

        default:
          this.logService.warning("Unknown message type:", msg.kind, msg.message);
          break;
      }
    });

    for (const path of this.ipcServer.getPaths()) {
      this.logService.info("Native messaging server started at:", path);
    }

    ipcMain.on("nativeMessagingReply", (event, msg) => {
      if (msg != null) {
        this.send(msg);
      }
    });
  }

  /**
   * The client type a connected client announced, `Unknown` for one that announced none, or
   * `undefined` for a client that is not connected.
   *
   * `desktop_proxy` always announces, so `Unknown` also covers a proxy that predates the
   * announcement.
   */
  clientTypeFor(clientId: number): DesktopIpcPeerClientType | undefined {
    return this.clients.get(clientId);
  }

  /**
   * The ids of the clients currently connected to the native messaging server.
   */
  connectedClientIds(): number[] {
    return [...this.clients.keys()];
  }

  send(message: object) {
    this.logService.debug("Native messaging reply:", message);
    this.ipcServer?.send(JSON.stringify(message));
  }

  sendTo(clientId: number, message: object) {
    this.logService.debug("Native messaging targeted reply to client", clientId, ":", message);
    this.ipcServer?.sendTo(clientId, JSON.stringify(message));
  }

  private async generateChromeJson(binaryPath: string) {
    return {
      name: "com.8bit.bitwarden",
      description: "Bitwarden desktop <-> browser bridge",
      path: binaryPath,
      type: "stdio",
      allowed_origins: await this.loadChromeIds(),
    };
  }

  private async generateFirefoxJson(binaryPath: string) {
    return {
      name: "com.8bit.bitwarden",
      description: "Bitwarden desktop <-> browser bridge",
      path: binaryPath,
      type: "stdio",
      allowed_extensions: ["{446900e4-71c2-419f-a6a7-df9c091e268b}"],
    };
  }

  async generateManifests() {
    const proxyPath = this.binaryPath();
    if (!existsSync(proxyPath)) {
      throw new Error(`Unable to find proxy binary: ${proxyPath}`);
    }
    // Browsers may not launch executables inside the Appx, only its execution aliases.
    const binaryPath = isWindowsStore() ? this.appxProxyAliasPath() : proxyPath;

    // When debugging against a dedicated chrome profile, only that profile gets a
    // manifest, so the real browser installs are left untouched.
    if (this.debugChromeProfileDir() != null) {
      await this.generateDebugChromeManifest(binaryPath);
      return;
    }

    switch (process.platform) {
      case "win32": {
        const destination = this.windowsManifestDirectory();
        await this.writeManifest(
          path.join(destination, "firefox.json"),
          await this.generateFirefoxJson(binaryPath),
        );
        await this.writeManifest(
          path.join(destination, "chrome.json"),
          await this.generateChromeJson(binaryPath),
        );

        const nmhs = this.getWindowsNMHS();
        for (const [name, [key, subkey]] of Object.entries(nmhs)) {
          let manifestPath = path.join(destination, "chrome.json");
          if (name === "Firefox") {
            manifestPath = path.join(destination, "firefox.json");
          }
          await windows_registry.createKey(key, subkey, manifestPath);
        }
        break;
      }
      case "darwin": {
        const nmhs = this.getDarwinNMHS();
        for (const [key, browserDirectory] of Object.entries(nmhs)) {
          if (
            this.getDarwinDetectPaths(key, browserDirectory).some((directory) =>
              existsSync(directory),
            )
          ) {
            const nmhsPath = path.join(browserDirectory, "NativeMessagingHosts");
            const manifestPath = path.join(nmhsPath, "com.8bit.bitwarden.json");

            try {
              let manifest: any = await this.generateChromeJson(binaryPath);
              if (key === "Firefox" || key === "Zen") {
                await fs.mkdir(nmhsPath, { recursive: true });
                manifest = await this.generateFirefoxJson(binaryPath);
              }

              await this.writeManifest(manifestPath, manifest);
            } catch (e) {
              this.logService.error(`Unable to install the ${key} manifest in ${nmhsPath}: ${e}`);
            }
          } else {
            this.logService.warning(`${key} not found, skipping.`);
          }
        }
        break;
      }
      case "linux": {
        // Because on linux, the path inside the sandbox is different, and we want to support:
        // Flatpak App, Unsandboxed App, Flatpak Browser, Unsandboxed Browser, Snap App, Unsandboxed App
        // and any combination of the above, we copy the binary to the applications native-messaging-hosts path
        // so that a canonical path to put in the manifest can be used.

        // Unsandboxed browser
        await this.createFirefoxDir(
          `${this.homedir()}/.config/mozilla/`,
          `${this.homedir()}/.mozilla`,
        );
        for (const [key, browserDirectory] of Object.entries(this.getLinuxNMHS())) {
          if (existsSync(browserDirectory)) {
            let nhmsPath = path.join(browserDirectory, "NativeMessagingHosts");
            if (key === "Firefox") {
              nhmsPath = path.join(browserDirectory, "native-messaging-hosts");
            }
            const browserBinaryPath = path.join(nhmsPath, ".bitwarden_desktop_proxy");

            // Only generate the NMHS dir if the browser directory exists
            await fs.mkdir(nhmsPath, { recursive: true });

            await this.linkOrCopy(binaryPath, browserBinaryPath);
            this.logService.info(
              `[Native messaging] Hard-linked ${binaryPath} to ${browserBinaryPath}`,
            );

            if (key === "Firefox") {
              await this.writeManifest(
                path.join(nhmsPath, "com.8bit.bitwarden.json"),
                await this.generateFirefoxJson(browserBinaryPath),
              );
            } else {
              await this.writeManifest(
                path.join(nhmsPath, "com.8bit.bitwarden.json"),
                await this.generateChromeJson(browserBinaryPath),
              );
            }
          } else {
            this.logService.warning(`${key} not found, skipping.`);
          }
        }

        await this.createFirefoxDir(
          `${this.homedir()}/.var/app/org.mozilla.firefox`,
          this.getFlatpakNMHS().Firefox,
        );
        for (const [key, value] of Object.entries(this.getFlatpakNMHS())) {
          if (existsSync(value)) {
            const sandboxedProxyBinaryPath = path.join(value, ".bitwarden_desktop_proxy");
            await this.linkOrCopy(binaryPath, sandboxedProxyBinaryPath);
            this.logService.info(
              `[Native messaging] Hard-linked ${binaryPath} to ${sandboxedProxyBinaryPath}`,
            );

            if (key === "Firefox") {
              await this.writeManifest(
                path.join(value, "com.8bit.bitwarden.json"),
                await this.generateFirefoxJson(sandboxedProxyBinaryPath),
              );
            } else if (
              key === "Chrome" ||
              key === "Chromium" ||
              key === "Microsoft Edge" ||
              key === "Vivaldi"
            ) {
              await this.writeManifest(
                path.join(value, "com.8bit.bitwarden.json"),
                await this.generateChromeJson(sandboxedProxyBinaryPath),
              );
            } else {
              this.logService.warning(`Flatpak ${key} not supported, skipping.`);
            }
          } else {
            this.logService.warning(`${key} not found, skipping.`);
          }
        }

        break;
      }
      default:
        break;
    }
  }

  // Chrome only reads per-profile NativeMessagingHosts directories on macOS and Linux;
  // on Windows it discovers hosts through the registry, which is shared with the
  // installed client, so the debug profile is not supported there.
  private debugChromeProfileDir(): string | null {
    const profileDir = process.env.BITWARDEN_CHROME_PROFILE_DIR;

    if (!profileDir) {
      return null;
    }

    if (process.platform === "win32") {
      this.logService.warning(
        "[Native messaging] BITWARDEN_CHROME_PROFILE_DIR is not supported on Windows, ignoring it",
      );
      return null;
    }

    return profileDir;
  }

  // Allow pointing chrome at a custom local profile for debugging
  private async generateDebugChromeManifest(binaryPath: string) {
    const profileDir = this.debugChromeProfileDir();

    if (!profileDir) {
      return;
    }

    const nmhsPath = path.join(profileDir, "NativeMessagingHosts");
    await fs.mkdir(nmhsPath, { recursive: true });

    await this.writeManifest(
      path.join(nmhsPath, "com.8bit.bitwarden.json"),
      await this.generateChromeJson(binaryPath),
    );
  }

  /**
   * @deprecated DuckDuckGo dropped support for the integration here
   * https://github.com/duckduckgo/apple-browsers/pull/7877. We will drop support after a
   * transition period.
   */
  async generateDdgManifests() {
    const manifest = {
      name: "com.8bit.bitwarden",
      description: "Bitwarden desktop <-> DuckDuckGo bridge",
      path: this.binaryPath(),
      type: "stdio",
      allowed_origins: await this.loadChromeIds(),
    };

    if (!existsSync(manifest.path)) {
      throw new Error(`Unable to find binary: ${manifest.path}`);
    }

    switch (process.platform) {
      case "darwin": {
        for (const [variant, browserDirectory] of Object.entries(this.getDarwinDdgNMHS())) {
          if (!existsSync(browserDirectory)) {
            this.logService.warning(`${variant} not found, skipping.`);
            continue;
          }

          const nmhsPath = path.join(browserDirectory, "NativeMessagingHosts");

          try {
            await fs.mkdir(nmhsPath, { recursive: true });
            await this.writeManifest(path.join(nmhsPath, "com.8bit.bitwarden.json"), manifest);
          } catch (e) {
            this.logService.error(`Unable to install the ${variant} manifest in ${nmhsPath}: ${e}`);
          }
        }
        break;
      }
      default:
        break;
    }
  }

  async removeManifests() {
    switch (process.platform) {
      case "win32": {
        const destination = this.windowsManifestDirectory();
        await this.removeIfExists(path.join(destination, "firefox.json"));
        await this.removeIfExists(path.join(destination, "chrome.json"));

        const nmhs = this.getWindowsNMHS();
        for (const [, [key, subkey]] of Object.entries(nmhs)) {
          await windows_registry.deleteKey(key, subkey);
        }
        break;
      }
      case "darwin": {
        const nmhs = this.getDarwinNMHS();
        for (const [, value] of Object.entries(nmhs)) {
          await this.removeIfExists(
            path.join(value, "NativeMessagingHosts", "com.8bit.bitwarden.json"),
          );
        }
        break;
      }
      case "linux": {
        for (const [key, value] of Object.entries(this.getLinuxNMHS())) {
          if (key === "Firefox") {
            await this.removeIfExists(
              path.join(value, "native-messaging-hosts", "com.8bit.bitwarden.json"),
            );
          } else {
            await this.removeIfExists(
              path.join(value, "NativeMessagingHosts", "com.8bit.bitwarden.json"),
            );
          }
        }

        for (const [, value] of Object.entries(this.getFlatpakNMHS())) {
          await this.removeIfExists(path.join(value, "com.8bit.bitwarden.json"));
          await this.removeIfExists(path.join(value, ".bitwarden_desktop_proxy"));
        }

        break;
      }
      default:
        break;
    }
  }

  async removeDdgManifests() {
    switch (process.platform) {
      case "darwin": {
        for (const browserDirectory of Object.values(this.getDarwinDdgNMHS())) {
          await this.removeIfExists(
            path.join(browserDirectory, "NativeMessagingHosts", "com.8bit.bitwarden.json"),
          );
        }
        break;
      }
      default:
        break;
    }
  }

  /*
    Helper functions to get the native messaging host paths for each platform.

    Note that for the chromium-based browsers (Edge, Brave, Vivaldi, etc.) they
    usually fallback to checking Chrome's NativeMessagingHosts path if the manifest
    is not found in their own path, but we still want to install the manifest in their
    own path as well if possible on macOS and Linux.

    This is because our code requires the browser paths to exist before installing the manifest,
    so the fallback included in these browsers won't work if the user hasn't installed Chrome
    first (or some other application created the folder for them).

    Each map is split into two groups:

      - Officially supported: Edge, Opera, Chrome, Firefox and Brave, including their
        beta/dev/nightly channels. Bitwarden tests and supports these.
      - Community maintained: contributed browsers. Kept on a best-effort basis.
  */

  private getWindowsNMHS() {
    return {
      // Officially supported
      "Microsoft Edge": [
        "HKCU",
        "SOFTWARE\\Microsoft\\Edge\\NativeMessagingHosts\\com.8bit.bitwarden",
      ],
      Chrome: ["HKCU", "SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\com.8bit.bitwarden"],
      Firefox: ["HKCU", "SOFTWARE\\Mozilla\\NativeMessagingHosts\\com.8bit.bitwarden"],
      Brave: [
        "HKCU",
        "SOFTWARE\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\com.8bit.bitwarden",
      ],

      // Community maintained
      Chromium: ["HKCU", "SOFTWARE\\Chromium\\NativeMessagingHosts\\com.8bit.bitwarden"],
      Vivaldi: ["HKCU", "SOFTWARE\\Vivaldi\\NativeMessagingHosts\\com.8bit.bitwarden"],
    };
  }

  private getDarwinNMHS() {
    /* eslint-disable no-useless-escape */
    return {
      // Officially supported
      "Microsoft Edge": `${this.homedir()}/Library/Application\ Support/Microsoft\ Edge/`,
      "Microsoft Edge Beta": `${this.homedir()}/Library/Application\ Support/Microsoft\ Edge\ Beta/`,
      "Microsoft Edge Dev": `${this.homedir()}/Library/Application\ Support/Microsoft\ Edge\ Dev/`,
      "Microsoft Edge Canary": `${this.homedir()}/Library/Application\ Support/Microsoft\ Edge\ Canary/`,
      Chrome: `${this.homedir()}/Library/Application\ Support/Google/Chrome/`,
      "Chrome Beta": `${this.homedir()}/Library/Application\ Support/Google/Chrome\ Beta/`,
      "Chrome Dev": `${this.homedir()}/Library/Application\ Support/Google/Chrome\ Dev/`,
      "Chrome Canary": `${this.homedir()}/Library/Application\ Support/Google/Chrome\ Canary/`,
      Firefox: `${this.homedir()}/Library/Application\ Support/Mozilla/`,
      Brave: `${this.homedir()}/Library/Application\ Support/BraveSoftware/Brave-Browser/`,
      "Brave Beta": `${this.homedir()}/Library/Application\ Support/BraveSoftware/Brave-Browser-Beta/`,
      "Brave Nightly": `${this.homedir()}/Library/Application\ Support/BraveSoftware/Brave-Browser-Nightly/`,

      // Community maintained
      Chromium: `${this.homedir()}/Library/Application\ Support/Chromium/`,
      Vivaldi: `${this.homedir()}/Library/Application\ Support/Vivaldi/`,
      Zen: `${this.homedir()}/Library/Application\ Support/Zen/`,
      Helium: `${this.homedir()}/Library/Application\ Support/net.imput.helium/`,
      Arbalete: `${this.homedir()}/Library/Application\ Support/Arbalete/`,
      "Arbalete Dev": `${this.homedir()}/Library/Application\ Support/Arbalete\ Dev/`,
    };
    /* eslint-enable no-useless-escape */
  }

  /** The location of the DuckDuckGo native messaging manifests. */
  private getDarwinDdgNMHS() {
    /* eslint-disable no-useless-escape */
    return {
      DuckDuckGo: `${this.homedir()}/Library/Application\ Support/DuckDuckGo/`,
      "DuckDuckGo App Store": `${this.homedir()}/Library/Containers/com.duckduckgo.macos.browser/Data/Library/Application\ Support/`,
    };
    /* eslint-enable no-useless-escape */
  }

  private getDarwinDetectPaths(browser: string, browserDirectory: string): string[] {
    if (browser === "Firefox") {
      return [`${this.homedir()}/Library/Application Support/Firefox/`, browserDirectory];
    }

    return [browserDirectory];
  }

  private getLinuxNMHS() {
    return {
      // Officially supported
      "Microsoft Edge": `${this.homedir()}/.config/microsoft-edge/`,
      Chrome: `${this.homedir()}/.config/google-chrome/`,
      Firefox: `${this.homedir()}/.mozilla/`,
      Brave: `${this.homedir()}/.config/BraveSoftware/Brave-Browser/`,
      "Brave Beta": `${this.homedir()}/.config/BraveSoftware/Brave-Browser-Beta/`,
      "Brave Nightly": `${this.homedir()}/.config/BraveSoftware/Brave-Browser-Nightly/`,
      // Brave Origin is a standalone Brave build with its own profile
      // directory; it does not read the Brave-Browser manifest (#25589).
      "Brave Origin": `${this.homedir()}/.config/BraveSoftware/Brave-Origin/`,
      "Brave Origin Beta": `${this.homedir()}/.config/BraveSoftware/Brave-Origin-Beta/`,
      "Brave Origin Nightly": `${this.homedir()}/.config/BraveSoftware/Brave-Origin-Nightly/`,

      // Community maintained
      Chromium: `${this.homedir()}/.config/chromium/`,
      Vivaldi: `${this.homedir()}/.config/vivaldi/`,
      Helium: `${this.homedir()}/.config/net.imput.helium/`,
    };
  }

  // Firefox may be installed without the dir it reads native messaging hosts from
  // (e.g. XDG profiles in ~/.config/mozilla, no ~/.mozilla). Create it so Firefox is detected.
  // E.g. firefoxDir: ~/.config/mozilla/, hostsDir: ~/.mozilla
  private async createFirefoxDir(firefoxDir: string, hostsDir: string) {
    if (!existsSync(firefoxDir)) {
      return;
    }

    await fs.mkdir(hostsDir, { recursive: true });
  }

  private getFlatpakNMHS() {
    return {
      // Officially supported
      "Microsoft Edge": `${this.homedir()}/.var/app/com.microsoft.Edge/config/microsoft-edge/NativeMessagingHosts/`,
      Chrome: `${this.homedir()}/.var/app/com.google.Chrome/config/google-chrome/NativeMessagingHosts/`,
      Firefox: `${this.homedir()}/.var/app/org.mozilla.firefox/.mozilla/native-messaging-hosts/`,

      // Community maintained
      Chromium: `${this.homedir()}/.var/app/org.chromium.Chromium/config/chromium/NativeMessagingHosts/`,
      Vivaldi: `${this.homedir()}/.var/app/com.vivaldi.Vivaldi/config/vivaldi/NativeMessagingHosts/`,
    };
  }

  private async writeManifest(destination: string, manifest: object) {
    this.logService.debug(`Writing manifest: ${destination}`);

    if (!existsSync(path.dirname(destination))) {
      await fs.mkdir(path.dirname(destination));
    }

    await fs.writeFile(destination, JSON.stringify(manifest, null, 2));
  }

  private async loadChromeIds(): Promise<string[]> {
    const ids: Set<string> = new Set([
      // Chrome extension
      "chrome-extension://nngceckbapebfimnlniiiahkandclblb/",
      // Chrome beta extension
      "chrome-extension://hccnnhgbibccigepcmlgppchkpfdophk/",
      // Edge extension
      "chrome-extension://jbkfoedolllekgbhcbcoahefnbanhhlh/",
      // Opera extension
      "chrome-extension://ccnckbpmaceehanjmeomladnmlffdjgn/",
    ]);

    if (!isDev()) {
      return Array.from(ids);
    }

    // The dev builds of the extension have a different random ID per user, so to make development easier
    // we try to find the extension IDs from the user's Chrome profiles when we're running in dev mode.
    let chromePaths: string[];
    switch (process.platform) {
      case "darwin": {
        chromePaths = Object.entries(this.getDarwinNMHS())
          .filter(([key]) => key !== "Firefox")
          .map(([, value]) => value);
        break;
      }
      case "linux": {
        chromePaths = Object.entries(this.getLinuxNMHS())
          .filter(([key]) => key !== "Firefox")
          .map(([, value]) => value);
        break;
      }
      case "win32": {
        // TODO: Add more supported browsers for Windows?
        chromePaths = [
          path.join(process.env.LOCALAPPDATA, "Microsoft", "Edge", "User Data"),
          path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "User Data"),
        ];
        break;
      }
    }

    const debugProfileDir = this.debugChromeProfileDir();
    if (debugProfileDir != null) {
      chromePaths.push(debugProfileDir);
    }

    for (const chromePath of chromePaths) {
      try {
        // The chrome profile directories are named "Default", "Profile 1", "Profile 2", etc.
        const profiles = (await fs.readdir(chromePath)).filter((f) => {
          const lower = f.toLowerCase();
          return lower == "default" || lower.startsWith("profile ");
        });

        for (const profile of profiles) {
          // Chrome writes keyboard-shortcut assignments to "Preferences" only when "was_assigned"
          // is true. Freshly-loaded dev extensions may have the correct commands in
          // "Secure Preferences" but not yet in "Preferences", so scan both files.
          for (const prefsFile of ["Preferences", "Secure Preferences"]) {
            try {
              const prefs = JSON.parse(
                await fs.readFile(path.join(chromePath, profile, prefsFile), "utf8"),
              );
              const commands: Map<string, any> = prefs.extensions?.commands;

              // If one of the commands is autofill_login or generate_password, we know it's probably the Bitwarden extension
              for (const { command_name, extension } of Object.values(commands ?? {})) {
                if (command_name === "autofill_login" || command_name === "generate_password") {
                  ids.add(`chrome-extension://${extension}/`);
                  this.logService.info(`Found extension from ${chromePath}: ${extension}`);
                }
              }

              // Match via settings too. Sometimes global commands don't register properly.
              const settings: Map<string, any> = prefs.extensions?.settings;
              for (const [extension, setting] of Object.entries(settings ?? {})) {
                if (setting.commands) {
                  for (const [command_name] of Object.entries(setting.commands)) {
                    if (command_name === "autofill_login" || command_name === "generate_password") {
                      ids.add(`chrome-extension://${extension}/`);
                      this.logService.info(`Found extension ${chromePath}: ${extension}`);
                    }
                  }
                }
              }
            } catch (e) {
              this.logService.info(`Error reading preferences: ${e}`);
            }
          }
        }
      } catch {
        // Browser is not installed, we can just skip it
      }
    }

    return Array.from(ids);
  }

  private binaryPath() {
    const ext = process.platform === "win32" ? ".exe" : "";

    if (isDev()) {
      const devPath = path.join(
        this.appPath,
        "..",
        "desktop_native",
        "target",
        "debug",
        `desktop_proxy${ext}`,
      );

      // isDev() returns true when using a production build with ELECTRON_IS_DEV=1,
      // so we need to fall back to the prod binary if the dev binary doesn't exist.
      if (existsSync(devPath)) {
        return devPath;
      }
    }

    return path.join(path.dirname(this.exePath), `desktop_proxy${ext}`);
  }

  /**
   * Where the manifests the registry points browsers at are written.
   *
   * The Appx's writes to new AppData folders are redirected into the package, where browsers
   * looking at the original path won't find them. So the Appx writes them into its package folder
   * directly, and registers that path. Its install directory is named for the package full name,
   * `<name>_<version>_<arch>_<resourceId>_<publisherId>`, and its family name is
   * `<name>_<publisherId>`.
   */
  private windowsManifestDirectory() {
    if (!isWindowsStore()) {
      return path.join(this.userPath, "browsers");
    }

    const [, name, publisherId] = process.resourcesPath.match(
      /\\WindowsApps\\([^_\\]+)_[^\\]*_([^_\\]+)\\/,
    );
    return path.join(
      process.env.LOCALAPPDATA,
      "Packages",
      `${name}_${publisherId}`,
      "LocalState",
      "browsers",
    );
  }

  /** The proxy's execution alias, as declared in custom-appx-extensions.*.xml. */
  private appxProxyAliasPath() {
    const alias = process.resourcesPath.includes("8bitSolutionsLLC.BitwardenBeta_")
      ? "bitwarden_beta_desktop_proxy.exe"
      : "bitwarden_desktop_proxy.exe";
    return path.join(process.env.LOCALAPPDATA, "Microsoft", "WindowsApps", alias);
  }

  private homedir() {
    if (process.platform === "darwin") {
      return userInfo().homedir;
    } else if (process.env.SNAP) {
      // Snap mounts a different user directory, making it impossible to access the unsandboxed paths of native messaging hosts under that dir.
      const username = userInfo().username;
      return path.join("/home", username);
    } else {
      return homedir();
    }
  }

  private async removeIfExists(path: string) {
    if (existsSync(path)) {
      await fs.unlink(path);
    }
  }

  private async linkOrCopy(source: string, destination: string) {
    try {
      if (existsSync(destination)) {
        await fs.unlink(destination);
      }
      await fs.link(source, destination);
      this.logService.info(`[Native messaging] Hard-linked ${source} to ${destination}`);
    } catch (e) {
      this.logService.warning(
        `[Native messaging] Failed to hard-link ${source} to ${destination}, copying instead: ${e}`,
      );
      await fs.copyFile(source, destination);
      this.logService.info(`[Native messaging] Copied ${source} to ${destination}`);
    }
  }
}

/** The client announcement carried by a `Connected` event, or `undefined` if it has none. */
function parseAnnouncement(message: string | null | undefined): IpcClientTypeMessage | undefined {
  if (message == null) {
    return undefined;
  }

  try {
    const json: unknown = JSON.parse(message);
    return isIpcClientTypeMessage(json) ? json : undefined;
  } catch {
    return undefined;
  }
}
