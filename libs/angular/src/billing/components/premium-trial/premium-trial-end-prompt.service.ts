import { inject, Injectable } from "@angular/core";
import {
  distinctUntilChanged,
  EMPTY,
  exhaustMap,
  filter,
  from,
  map,
  Observable,
  switchMap,
  take,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";
import { BILLING_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

import { PremiumTrialEndedDialogComponent } from "./premium-trial-ended-dialog.component";

/**
 * Whether this device has already told the account that its reverse Premium trial ended. Kept
 * through logout, so signing out and back in does not show the prompt again.
 */
export const PREMIUM_TRIAL_END_PROMPT_SHOWN = new UserKeyDefinition<boolean>(
  BILLING_DISK,
  "premiumTrialEndPromptShown",
  {
    deserializer: (shown) => shown,
    clearOn: [],
  },
);

/**
 * Shows the "Your Premium trial has ended" prompt once for each account on a device.
 *
 * The prompt is shown the first time the account is seen with an ended trial: when the trial runs
 * out while the app is open, or the next time the app is opened afterwards. An account that has
 * since bought premium, or gets it from an organization, has no trial to report and is not prompted.
 */
@Injectable({ providedIn: "root" })
export class PremiumTrialEndPromptService {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly stateProvider = inject(StateProvider);

  /**
   * Shows the prompt when it is due, for as long as this is subscribed to. Subscribe from a screen
   * that is only shown to a signed-in user with an unlocked vault, so the prompt never opens over
   * the login or lock screen.
   */
  readonly promptWhenTrialEnds$: Observable<void> = this.accountService.activeAccount$.pipe(
    switchMap((account) => (account ? this.trialEndedUnannounced$(account.id) : EMPTY)),
    // One prompt at a time: an account switch while a prompt is being opened does not stack another.
    exhaustMap((userId) => from(this.show(userId))),
  );

  /** Emits the user's id when their trial has ended and this device has not said so yet. */
  private trialEndedUnannounced$(userId: UserId): Observable<UserId> {
    return this.billingAccountProfileStateService.premiumTrial$(userId).pipe(
      map((trial) => trial?.status === PremiumTrialStatus.Ended),
      distinctUntilChanged(),
      filter((ended) => ended),
      switchMap(() => this.shownState(userId).state$.pipe(take(1))),
      filter((shown) => !shown),
      map(() => userId),
    );
  }

  private async show(userId: UserId): Promise<void> {
    // Recorded before the dialog opens, so a second window or a quick reopen cannot show it twice.
    await this.shownState(userId).update(() => true);
    PremiumTrialEndedDialogComponent.open(this.dialogService);
  }

  private shownState(userId: UserId) {
    return this.stateProvider.getUser(userId, PREMIUM_TRIAL_END_PROMPT_SHOWN);
  }
}
