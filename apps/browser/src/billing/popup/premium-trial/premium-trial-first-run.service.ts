import { inject, Injectable, signal } from "@angular/core";

import { UserId } from "@bitwarden/common/types/guid";

import { PremiumTrialTourService } from "./premium-trial-tour.service";

/**
 * The reverse Premium trial's part in what the vault page does when it opens. The page tells it
 * once its own first-run prompts are done; when the tour begins, and when a coach mark may open,
 * are decided here.
 *
 * Provided by the page, so each open of the page starts not ready.
 */
@Injectable()
export class PremiumTrialFirstRunService {
  private readonly premiumTrialTourService = inject(PremiumTrialTourService);

  private readonly promptsDone = signal(false);
  /**
   * True once the page has shown whichever first-run prompt was due on this open. The tour waits
   * for it, so a coach mark does not open underneath a prompt.
   */
  readonly ready = this.promptsDone.asReadonly();

  /**
   * Called by the page when it has finished opening its first-run prompts. The tour of the
   * trial's top features begins on an open that showed the result of an import.
   */
  async promptsOpened(userId: UserId, shown: { showedImportResult: boolean }): Promise<void> {
    try {
      if (shown.showedImportResult) {
        await this.premiumTrialTourService.start(userId);
      }
    } finally {
      this.promptsDone.set(true);
    }
  }
}
