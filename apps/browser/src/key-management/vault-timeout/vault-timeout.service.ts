import { VaultTimeoutService as BaseVaultTimeoutService } from "@bitwarden/common/key-management/vault-timeout/services/vault-timeout.service";

import { SafariApp } from "../../browser/safariApp";

const SAFARI_RETRY_DELAY_MS = 10 * 1000;

export default class VaultTimeoutService extends BaseVaultTimeoutService {
  startCheck() {
    if (this.platformUtilsService.isSafari()) {
      this.checkVaultTimeout().catch((error) => this.logService.error(error));
      this.checkSafari().catch((error) => this.logService.error(error));
      return;
    }

    super.startCheck();
  }

  // This is a work-around to safari adding an arbitrary delay to setTimeout and
  //  setIntervals. It works by calling the native extension which sleeps for 10s,
  //  efficiently replicating setInterval.
  async checkSafari() {
    while (true) {
      try {
        await SafariApp.sendMessageToApp("sleep");
        // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
        // eslint-disable-next-line @typescript-eslint/no-floating-promises
        this.checkVaultTimeout();
      } catch (e) {
        // eslint-disable-next-line
        console.log("Exception Safari VaultTimeout", e);
        if (e instanceof TypeError || e instanceof ReferenceError) {
          // The native messaging API is missing, so retrying cannot succeed: this is not
          // Safari. Fall back to the timer-based check.
          super.startCheck();
          return;
        }
        // Wait before retrying so a failing native call cannot become a busy loop.
        await new Promise((resolve) => setTimeout(resolve, SAFARI_RETRY_DELAY_MS));
      }
    }
  }
}
