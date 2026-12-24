import { inject, Inject, Injectable } from "@angular/core";

import { WINDOW } from "@bitwarden/angular/services/injection-tokens";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";
import { FilePickerPopout } from "@bitwarden/vault";

import { BrowserApi } from "../../../platform/browser/browser-api";
import BrowserPopupUtils from "../../../platform/browser/browser-popup-utils";
import { requiresFilePickerPopout } from "../../../tools/popup/utils/requires-file-picker-popout";
import { VaultPopoutType } from "../utils/vault-popout-window";

const IMPORT_MODE_PARAM = "sshKeyMode";
const IMPORT_MODE_VALUE = "import";

/**
 * Moves the add/edit item view to a popout window when a native file picker in the popup would
 * close it. The popout opens the same route in import mode. The popup view cache carries the
 * form fields over.
 */
@Injectable()
export class BrowserFilePickerPopout implements FilePickerPopout {
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);

  constructor(@Inject(WINDOW) private readonly win: Window) {}

  async ensureFilePickerAvailable(): Promise<boolean> {
    if (!BrowserPopupUtils.inPopup(this.win) || !requiresFilePickerPopout(this.win)) {
      return true;
    }

    try {
      const popout = await BrowserPopupUtils.openPopout(
        `popup/index.html${this.hashWithImportMode()}`,
        { singleActionKey: VaultPopoutType.addEditVaultItem },
      );
      if (popout != null) {
        BrowserApi.closePopup(this.win);
      }
    } catch (error) {
      this.logService.error("Failed to open the file picker popout", error);
      this.toastService.showToast({
        variant: "error",
        title: "",
        message: this.i18nService.t("unexpectedError"),
      });
    }
    return false;
  }

  startsInImportMode(): boolean {
    return this.hashParams().get(IMPORT_MODE_PARAM) === IMPORT_MODE_VALUE;
  }

  private hashParams(): URLSearchParams {
    const hash = this.win.location.hash;
    const queryStart = hash.indexOf("?");
    return new URLSearchParams(queryStart === -1 ? "" : hash.substring(queryStart + 1));
  }

  private hashWithImportMode(): string {
    const hash = this.win.location.hash;
    const queryStart = hash.indexOf("?");
    const path = queryStart === -1 ? hash : hash.substring(0, queryStart);
    const params = this.hashParams();
    params.set(IMPORT_MODE_PARAM, IMPORT_MODE_VALUE);
    return `${path}?${params.toString()}`;
  }
}
