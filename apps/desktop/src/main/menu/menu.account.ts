import { BrowserWindow, dialog, MenuItemConstructorOptions } from "electron";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { UrlType } from "@bitwarden/common/platform/misc/safe-urls";
import { Utils } from "@bitwarden/common/platform/misc/utils";

import { SafeShell } from "../../platform/main/safe-shell.main";
import { isMacAppStore, isWindowsStore } from "../platform-utils.main";

import { IMenubarMenu } from "./menubar";

export class AccountMenu implements IMenubarMenu {
  readonly id: string = "accountMenu";

  get label(): string {
    return this.localize("account");
  }

  get items(): MenuItemConstructorOptions[] {
    const items = [this.premiumMembership];
    if (this._hasMasterPassword) {
      items.push(this.changeMasterPassword);
    }
    // TODO: PM-34438 - remove flag check and always push this.devices
    if (this._desktopAddDevices) {
      items.push(this.devices);
    }
    items.push(this.twoStepLogin);
    items.push(this.fingerprintPhrase);
    items.push(this.separator);
    items.push(this.deleteAccount);
    return items;
  }

  private readonly _i18nService: I18nService;
  private readonly _messagingService: MessagingService;
  private readonly _webVaultUrl: string;
  private readonly _window: BrowserWindow;
  private readonly _isLocked: boolean;
  private readonly _hasMasterPassword: boolean;
  private readonly _hasPremium: boolean;
  // TODO: PM-34438 - remove _desktopAddDevices field and desktopAddDevices constructor param
  private readonly _desktopAddDevices: boolean;

  constructor(
    i18nService: I18nService,
    messagingService: MessagingService,
    webVaultUrl: string,
    window: BrowserWindow,
    isLocked: boolean,
    hasMasterPassword: boolean,
    hasPremium: boolean,
    private shell: SafeShell,
    desktopAddDevices: boolean = false,
  ) {
    this._i18nService = i18nService;
    this._messagingService = messagingService;
    this._webVaultUrl = webVaultUrl;
    this._window = window;
    this._isLocked = isLocked;
    this._hasMasterPassword = hasMasterPassword;
    this._hasPremium = hasPremium;
    // TODO: PM-34438 - remove this assignment
    this._desktopAddDevices = desktopAddDevices;
  }

  private get premiumMembership(): MenuItemConstructorOptions {
    return {
      label: this.localize("premiumMembership"),
      click: () => this.sendMessage("openPremium"),
      id: "premiumMembership",
      // Only an upgrade path — hidden once the user already has premium (PM-39452).
      visible: !isWindowsStore() && !isMacAppStore() && !this._hasPremium,
      enabled: !this._isLocked,
    };
  }

  private get changeMasterPassword(): MenuItemConstructorOptions {
    return {
      label: this.localize("changeMasterPassword"),
      id: "changeMasterPassword",
      click: () => this.sendMessage("openChangePasswordDialog"),
      enabled: !this._isLocked,
    };
  }

  private get devices(): MenuItemConstructorOptions {
    return {
      label: this.localize("devices"),
      id: "devices",
      click: () => this.sendMessage("openDevicesDialog"),
      enabled: !this._isLocked,
    };
  }

  private get twoStepLogin(): MenuItemConstructorOptions {
    return {
      label: this.localize("twoStepLogin"),
      id: "twoStepLogin",
      click: async () => {
        const result = await dialog.showMessageBox(this._window, {
          title: this.localize("twoStepLogin"),
          message: this.localize("twoStepLogin"),
          detail: this._i18nService.t(
            "twoStepLoginConfirmationWithHost",
            Utils.getHostname(this._webVaultUrl),
          ),
          buttons: [this.localize("yes"), this.localize("no")],
          cancelId: 1,
          defaultId: 0,
          noLink: true,
        });
        if (result.response === 0) {
          void this.shell.openExternal(this._webVaultUrl, UrlType.WebUrl);
        }
      },
      enabled: !this._isLocked,
    };
  }

  private get fingerprintPhrase(): MenuItemConstructorOptions {
    return {
      label: this.localize("fingerprintPhrase"),
      id: "fingerprintPhrase",
      click: () => this.sendMessage("showFingerprintPhrase"),
      enabled: !this._isLocked,
    };
  }

  private get deleteAccount(): MenuItemConstructorOptions {
    return {
      label: this.localize("deleteAccount"),
      id: "deleteAccount",
      click: () => this.sendMessage("deleteAccount"),
      enabled: !this._isLocked,
    };
  }

  private get separator(): MenuItemConstructorOptions {
    return { type: "separator" };
  }

  private localize(s: string) {
    return this._i18nService.t(s);
  }

  private sendMessage(message: string, args?: any) {
    this._messagingService.send(message, args);
  }
}
