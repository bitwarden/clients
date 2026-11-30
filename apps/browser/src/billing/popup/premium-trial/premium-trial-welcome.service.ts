import { inject, Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";

import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";
import { BILLING_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

import {
  PremiumTrialWelcomeDialogComponent,
  PremiumTrialWelcomeResult,
} from "./premium-trial-welcome-dialog.component";

/**
 * Whether this device has already shown the account the reverse Premium trial welcome. Kept
 * through logout, so signing out and back in does not show the welcome again.
 */
export const PREMIUM_TRIAL_WELCOME_SHOWN = new UserKeyDefinition<boolean>(
  BILLING_DISK,
  "premiumTrialWelcomeShown",
  {
    deserializer: (shown) => shown,
    clearOn: [],
  },
);

/** Shows the reverse Premium trial welcome once for each account on a device. */
@Injectable({ providedIn: "root" })
export class PremiumTrialWelcomeService {
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly stateProvider = inject(StateProvider);

  /**
   * Opens the welcome if the user is in a running trial and has not seen it on this device.
   *
   * @returns `undefined` when the welcome was not opened; otherwise what the user chose, or `null`
   * when they closed it without choosing.
   */
  async conditionallyOpen(userId: UserId): Promise<PremiumTrialWelcomeResult | null | undefined> {
    const trial = await firstValueFrom(
      this.billingAccountProfileStateService.premiumTrial$(userId),
    );
    if (trial?.status !== PremiumTrialStatus.Active) {
      return undefined;
    }

    const shownState = this.stateProvider.getUser(userId, PREMIUM_TRIAL_WELCOME_SHOWN);
    if (await firstValueFrom(shownState.state$)) {
      return undefined;
    }

    // Recorded before the dialog opens, so closing the popup with the welcome on screen does not
    // bring it back the next time.
    await shownState.update(() => true);
    const result = await firstValueFrom(
      PremiumTrialWelcomeDialogComponent.open(this.dialogService).closed,
    );
    return result ?? null;
  }
}
