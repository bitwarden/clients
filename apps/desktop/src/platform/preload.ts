import { ipcRenderer, IpcRendererEvent } from "electron";

import { DeviceType } from "@bitwarden/common/enums";
import { ThemeType, LogLevelType } from "@bitwarden/common/platform/enums";
import { ForwardedIpcMessage, IpcMessage } from "@bitwarden/common/platform/ipc";
import { Message as PlatformMessage } from "@bitwarden/common/platform/messaging";

import {
  allowBrowserintegrationOverride,
  isAppImage,
  isFlatpak,
  isMacAppStore,
  isSnapStore,
  isWindowsPortable,
  isWindowsStore,
  EnvAccessTokenLocation,
  accessTokenLocation,
} from "../main/platform-utils.main";
import {
  EncryptedMessageResponse,
  Message,
  UnencryptedMessageResponse,
} from "../models/native-messaging";
import { isDev } from "../utils";

import { ClipboardWriteMessage } from "./types/clipboard";
import { PickedFile, PickFilesOptions } from "./types/file-picker";

type MessagingServiceMessage = PlatformMessage<Record<string, unknown>>;
type MessagingServiceCallback = (message: MessagingServiceMessage) => void;

const storage = {
  get: <T>(key: string): Promise<T> => ipcRenderer.invoke("storageService", { action: "get", key }),
  has: (key: string): Promise<boolean> =>
    ipcRenderer.invoke("storageService", { action: "has", key }),
  save: (key: string, obj: any): Promise<void> =>
    ipcRenderer.invoke("storageService", { action: "save", key, obj }),
  remove: (key: string): Promise<void> =>
    ipcRenderer.invoke("storageService", { action: "remove", key }),
};

const passwords = {
  get: (key: string, keySuffix: string): Promise<string> =>
    ipcRenderer.invoke("keytar", { action: "getPassword", key, keySuffix }),
  has: (key: string, keySuffix: string): Promise<boolean> =>
    ipcRenderer.invoke("keytar", { action: "hasPassword", key, keySuffix }),
  set: (key: string, keySuffix: string, value: string): Promise<void> =>
    ipcRenderer.invoke("keytar", { action: "setPassword", key, keySuffix, value }),
  delete: (key: string, keySuffix: string): Promise<void> =>
    ipcRenderer.invoke("keytar", { action: "deletePassword", key, keySuffix }),
};

const clipboard = {
  read: (): Promise<string> => ipcRenderer.invoke("clipboard.read"),
  write: (message: ClipboardWriteMessage) => ipcRenderer.invoke("clipboard.write", message),
};

const powermonitor = {
  isLockMonitorAvailable: (): Promise<boolean> =>
    ipcRenderer.invoke("powermonitor.isLockMonitorAvailable"),
};

const nativeMessaging = {
  sendReply: (message: EncryptedMessageResponse | UnencryptedMessageResponse) => {
    ipcRenderer.send("nativeMessagingReply", message);
  },
  onMessage: (callback: (message: Message) => void) => {
    ipcRenderer.on("nativeMessaging", (_event, message) => callback(message));
  },

  manifests: {
    generate: (create: boolean): Promise<Error | null> =>
      ipcRenderer.invoke("nativeMessaging.manifests", { create }),
    /**
     * @deprecated DuckDuckGo dropped support for the integration here
     * https://github.com/duckduckgo/apple-browsers/pull/7877. We will drop support after a
     * transition period.
     */
    generateDuckDuckGo: (create: boolean): Promise<Error | null> =>
      ipcRenderer.invoke("nativeMessaging.ddgManifests", { create }),
  },
};

const ipcService = {
  onMessage: (callback: (message: ForwardedIpcMessage) => void) => {
    ipcRenderer.on("ipc.onMessage", (_event, message: ForwardedIpcMessage) => {
      callback(message);
    });
  },

  send: (message: IpcMessage) => {
    ipcRenderer.send("ipc.send", message);
  },
};

const ephemeralStore = {
  setEphemeralValue: (key: string, value: string): Promise<void> =>
    ipcRenderer.invoke("setEphemeralValue", { key, value }),
  getEphemeralValue: (key: string): Promise<string> => ipcRenderer.invoke("getEphemeralValue", key),
  removeEphemeralValue: (key: string): Promise<void> =>
    ipcRenderer.invoke("deleteEphemeralValue", key),
  listEphemeralValueKeys: (): Promise<string[]> => ipcRenderer.invoke("listEphemeralValueKeys"),
};

const localhostCallbackService = {
  openSsoPrompt: (
    codeChallenge: string,
    state: string,
    email: string,
    orgSsoIdentifier?: string,
  ): Promise<void> => {
    return ipcRenderer.invoke("openSsoPrompt", { codeChallenge, state, email, orgSsoIdentifier });
  },
};

export default {
  versions: {
    app: (): Promise<string> => ipcRenderer.invoke("appVersion"),
    registerSdkVersionProvider: (provide: (resolve: (version: string) => void) => void) => {
      const resolve = (version: string) => ipcRenderer.send("sdkVersion", version);

      ipcRenderer.on("sdkVersion", () => {
        provide(resolve);
      });
    },
  },
  deviceType: deviceType(),
  isDev: isDev(),
  isMacAppStore: isMacAppStore(),
  isWindowsStore: isWindowsStore(),
  isWindowsPortable: isWindowsPortable(),
  forceDiskAccessTokenStorage: accessTokenLocation() === EnvAccessTokenLocation.Disk,
  isFlatpak: isFlatpak(),
  isSnapStore: isSnapStore(),
  isAppImage: isAppImage(),
  allowBrowserintegrationOverride: allowBrowserintegrationOverride(),
  reloadProcess: () => ipcRenderer.send("reload-process"),
  registerUpdateRestartHandler: (provide: (resolve: (canRestart: boolean) => void) => void) => {
    const resolve = (canRestart: boolean) => ipcRenderer.send("confirmUpdateRestart", canRestart);

    ipcRenderer.on("confirmUpdateRestart", () => {
      provide(resolve);
    });
  },
  focusWindow: () => ipcRenderer.send("window-focus"),
  hideWindow: () => ipcRenderer.send("window-hide"),
  log: (level: LogLevelType, message?: any, ...optionalParams: any[]) =>
    ipcRenderer.invoke("ipc.log", { level, message, optionalParams }),

  getSystemTheme: (): Promise<ThemeType> => ipcRenderer.invoke("systemTheme"),
  onSystemThemeUpdated: (callback: (theme: ThemeType) => void): (() => void) => {
    const wrapper = (_event: IpcRendererEvent, theme: ThemeType) => callback(theme);
    ipcRenderer.on("systemThemeUpdated", wrapper);
    return () => ipcRenderer.removeListener("systemThemeUpdated", wrapper);
  },

  isWindowVisible: (): Promise<boolean> => ipcRenderer.invoke("windowVisible"),

  getLanguageFile: (formattedLocale: string): Promise<object> =>
    ipcRenderer.invoke("getLanguageFile", formattedLocale),

  sendMessage: (message: MessagingServiceMessage) => ipcRenderer.send("messagingService", message),
  onMessage: {
    addListener: (callback: MessagingServiceCallback): (() => void) => {
      const wrapper = (_event: IpcRendererEvent, message: MessagingServiceMessage) => {
        if (message.command) {
          callback(message);
        }
      };
      ipcRenderer.addListener("messagingService", wrapper);
      return () => ipcRenderer.removeListener("messagingService", wrapper);
    },
  },

  launchUri: (uri: string) => ipcRenderer.invoke("launchUri", uri),

  filePicker: {
    isEnabled: (): Promise<boolean> => ipcRenderer.invoke("filePicker.isEnabled"),
    pickFiles: (options: PickFilesOptions): Promise<PickedFile[] | null> =>
      ipcRenderer.invoke("filePicker.pickFiles", options),
  },

  autoBackup: {
    pickFolder: (): Promise<string | null> => ipcRenderer.invoke("autoBackup.pickFolder"),
    saveFile: (req: {
      targetPath: string;
      fileName: string;
      data: string | Uint8Array;
    }): Promise<void> => ipcRenderer.invoke("autoBackup.saveFile", req),
    listFiles: (
      targetPath: string,
    ): Promise<Array<{ idOrPath: string; fileName: string; createdAtMs: number }>> =>
      ipcRenderer.invoke("autoBackup.listFiles", targetPath),
    deleteFile: (filePath: string): Promise<void> =>
      ipcRenderer.invoke("autoBackup.deleteFile", filePath),
    sftpSave: (req: {
      config: {
        host: string;
        port: number;
        username: string;
        password?: string;
        privateKey?: string;
        remotePath: string;
      };
      fileName: string;
      data: string | Uint8Array;
    }): Promise<void> => ipcRenderer.invoke("autoBackup.sftpSave", req),
    sftpList: (config: {
      host: string;
      port: number;
      username: string;
      password?: string;
      privateKey?: string;
      remotePath: string;
    }): Promise<Array<{ idOrPath: string; fileName: string; createdAtMs: number }>> =>
      ipcRenderer.invoke("autoBackup.sftpList", config),
    sftpDelete: (req: {
      config: {
        host: string;
        port: number;
        username: string;
        password?: string;
        privateKey?: string;
        remotePath: string;
      };
      filePath: string;
    }): Promise<void> => ipcRenderer.invoke("autoBackup.sftpDelete", req),
  },

  storage,
  passwords,
  clipboard,
  powermonitor,
  nativeMessaging,
  crypto,
  ephemeralStore,
  localhostCallbackService,
  ipcService,
};

function deviceType(): DeviceType {
  switch (process.platform) {
    case "win32":
      return DeviceType.WindowsDesktop;
    case "darwin":
      return DeviceType.MacOsDesktop;
    default:
      return DeviceType.LinuxDesktop;
  }
}
