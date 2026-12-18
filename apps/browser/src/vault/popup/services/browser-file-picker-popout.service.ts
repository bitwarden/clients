import { Inject, Injectable } from "@angular/core";

import { WINDOW } from "@bitwarden/angular/services/injection-tokens";
import { FilePickerPopout } from "@bitwarden/vault";

import { BrowserApi } from "../../../platform/browser/browser-api";
import BrowserPopupUtils from "../../../platform/browser/browser-popup-utils";
import { requiresFilePickerPopout } from "../../../tools/popup/utils/requires-file-picker-popout";
import { VaultPopoutType } from "../utils/vault-popout-window";

/**
 * Moves the add/edit item view to a popout window when a native file picker in the popup would
 * close it. The popout opens the same route, so the item type is kept and the rest of the form
 * starts fresh.
 */
@Injectable()
export class BrowserFilePickerPopout implements FilePickerPopout {
  constructor(@Inject(WINDOW) private readonly win: Window) {}

  async ensureFilePickerAvailable(): Promise<boolean> {
    if (!BrowserPopupUtils.inPopup(this.win) || !requiresFilePickerPopout(this.win)) {
      return true;
    }

    await BrowserPopupUtils.openPopout(`popup/index.html${this.win.location.hash}`, {
      singleActionKey: VaultPopoutType.addEditVaultItem,
      forceCloseExistingWindows: true,
    });
    BrowserApi.closePopup(this.win);
    return false;
  }
}
