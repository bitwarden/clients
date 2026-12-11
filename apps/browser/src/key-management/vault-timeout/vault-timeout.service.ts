import { VaultTimeoutService as BaseVaultTimeoutService } from "@bitwarden/common/key-management/vault-timeout/services/vault-timeout.service";

import { SafariApp } from "../../browser/safariApp";

/** How long to wait before calling the native app again after a failed call. */
const SAFARI_RETRY_DELAY_MS = 10 * 1000;

export default class VaultTimeoutService extends BaseVaultTimeoutService {
  /**
   * Starts the recurring vault timeout check.
   *
   * Safari gets its own loop, {@link checkSafari}, because it throttles timers in the
   * background. Every other browser uses the regular interval from the base class.
   */
  startCheck() {
    if (this.platformUtilsService.isSafari()) {
      this.checkVaultTimeout().catch((error) => this.logService.error(error));
      this.checkSafari().catch((error) => this.logService.error(error));
      return;
    }

    super.startCheck();
  }

  /**
   * Checks the vault timeout every 10 seconds on Safari.
   *
   * Safari delays `setTimeout` and `setInterval` in the background, so a timer cannot run this
   * check on time. Instead the native app sleeps for 10 seconds and then answers, and every
   * answer runs one check. That replicates `setInterval` without a timer.
   *
   * If the native call fails, one of two fallbacks applies:
   *
   * - `TypeError` or `ReferenceError`: the native messaging API does not exist, so this is not
   *   Safari and no retry can succeed. The regular interval check takes over and this loop ends.
   * - Any other error: wait 10 seconds, then call the native app again.
   *
   * Both fallbacks use timers. On Safari, where timers are throttled, the vault can therefore
   * lock minutes late for as long as the native call keeps failing. Before these fallbacks
   * existed, a failing call was retried at once, in a loop that pinned a CPU core and left the
   * background script unable to do anything else, timeouts included.
   */
  async checkSafari() {
    while (true) {
      try {
        // Resolves about 10 seconds later, once the native app has finished sleeping.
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
        // This may lead to multiple minutes before a vault timeout triggers, because of
        // Safari's aggressive background throttling.
        await new Promise((resolve) => setTimeout(resolve, SAFARI_RETRY_DELAY_MS));
      }
    }
  }
}
