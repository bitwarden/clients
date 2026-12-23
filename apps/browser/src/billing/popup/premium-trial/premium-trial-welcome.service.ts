import { inject, Injectable, signal } from "@angular/core";
import { firstValueFrom } from "rxjs";

import {
  BillingAccountProfileStateService,
  PREMIUM_TRIAL_REMINDER_DAYS,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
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
  private readonly configService = inject(ConfigService);
  private readonly dialogService = inject(DialogService);
  private readonly stateProvider = inject(StateProvider);

  private readonly closedWithoutChoice = signal(false);

  /** `true` once the welcome is closed without a choice, until {@link chipPointedTo} is called. */
  readonly pointToChip = this.closedWithoutChoice.asReadonly();

  /**
   * Opens the welcome if the user is in a running trial that is not in its last days, and has
   * not seen it on this device.
   *
   * @returns `null` when the welcome was not opened; otherwise what the user chose, or `undefined`
   * when they closed it without choosing.
   */
  async conditionallyOpen(userId: UserId): Promise<PremiumTrialWelcomeResult | null | undefined> {
    const serverSettings = await firstValueFrom(this.configService.serverSettings$);
    if (serverSettings?.suppressOnboardingInterstitials) {
      return null;
    }

    const trial = await firstValueFrom(
      this.billingAccountProfileStateService.premiumTrial$(userId),
    );
    if (trial?.status !== PremiumTrialStatus.Active || trial.lengthDays == null) {
      return null;
    }
    // In the trial's last days the user is told it is ending. "We've unlocked Premium for your
    // first 30 days" on top of that would contradict it, so the welcome is not shown that late.
    // This is reached when the trial is turned on for an account part-way through one, or on a
    // new install late in the trial.
    if (trial.daysRemaining <= PREMIUM_TRIAL_REMINDER_DAYS) {
      return null;
    }

    const shownState = this.stateProvider.getUser(userId, PREMIUM_TRIAL_WELCOME_SHOWN);
    if (await firstValueFrom(shownState.state$)) {
      return null;
    }

    // Recorded before the dialog opens, so closing the popup with the welcome on screen does not
    // bring it back the next time.
    await shownState.update(() => true);
    const result = await firstValueFrom(
      PremiumTrialWelcomeDialogComponent.open(this.dialogService, { lengthDays: trial.lengthDays })
        .closed,
    );
    if (result === undefined) {
      this.closedWithoutChoice.set(true);
    }
    return result;
  }

  /** Records that the user has been shown where the trial chip is. */
  chipPointedTo(): void {
    this.closedWithoutChoice.set(false);
  }
}
