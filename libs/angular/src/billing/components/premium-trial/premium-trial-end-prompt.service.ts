import { inject, Injectable } from "@angular/core";
import {
  combineLatest,
  concat,
  defer,
  distinctUntilChanged,
  EMPTY,
  exhaustMap,
  filter,
  firstValueFrom,
  from,
  ignoreElements,
  map,
  Observable,
  of,
  repeat,
  switchMap,
  takeWhile,
  timer,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PREMIUM_TRIAL_REMINDER_DAYS,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";
import {
  BILLING_DISK_LOCAL,
  BILLING_MEMORY,
  StateProvider,
  UserKeyDefinition,
} from "@bitwarden/state";

import {
  PremiumTrialEndedDialogComponent,
  PremiumTrialEndedResult,
} from "./premium-trial-ended-dialog.component";
import { PremiumTrialFreePlanDialogComponent } from "./premium-trial-free-plan-dialog.component";
import { PremiumTrialReminderDialogComponent } from "./premium-trial-reminder-dialog.component";

/** With this many days or fewer left, the trial is almost over. */
export const PREMIUM_TRIAL_ALMOST_OVER_DAYS = 2;

/**
 * The trial-ended prompt and chip are shown for this many days, counted from the first time this
 * client put the ended trial in front of the user.
 */
export const PREMIUM_TRIAL_ENDED_PROMPT_DAYS = 7;

/**
 * A client that has not shown the trial-ended prompt yet stops offering it this many days after
 * the trial ended. What a client remembers is kept on that client, so without this limit a new
 * device, a fresh install or cleared site data would bring the prompt back months later.
 */
export const PREMIUM_TRIAL_ENDED_MAX_AGE_DAYS = 30;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * The longest wait before checking the trial-ended window again. Timers do not run while a machine
 * sleeps.
 */
const MAX_RECHECK_MS = 60 * 60 * 1000;

/**
 * Whether the account chose the Free plan on this device when its reverse Premium trial ended.
 * Kept through logout, so signing out and back in does not bring the prompt back.
 */
export const PREMIUM_TRIAL_END_ACKNOWLEDGED = new UserKeyDefinition<boolean>(
  BILLING_DISK_LOCAL,
  "premiumTrialEndAcknowledged",
  {
    deserializer: (acknowledged) => acknowledged,
    clearOn: [],
  },
);

/**
 * When this client first showed the account that its trial had ended, in milliseconds since the
 * epoch. The trial-ended prompt and chip stop a fixed number of days after this, not after the
 * trial's end date, so a user who does not open the app in the week the trial ends still gets the
 * choice.
 */
export const PREMIUM_TRIAL_END_FIRST_SHOWN = new UserKeyDefinition<number>(
  BILLING_DISK_LOCAL,
  "premiumTrialEndFirstShown",
  {
    deserializer: (firstShown) => firstShown,
    clearOn: [],
  },
);

/** Whether this device has shown the account the "trial ends in a few days" reminder. */
export const PREMIUM_TRIAL_REMINDER_SHOWN = new UserKeyDefinition<boolean>(
  BILLING_DISK_LOCAL,
  "premiumTrialReminderShown",
  {
    deserializer: (shown) => shown,
    clearOn: [],
  },
);

/**
 * Whether the trial-ended prompt has been shown to the account since the app started. Held in
 * memory state, not in this service, because the browser extension builds a new popup, and a new
 * copy of this service, every time it is opened; memory state there belongs to the background and
 * lasts until the browser restarts or the vault locks, which reloads the extension.
 */
export const PREMIUM_TRIAL_ENDED_PROMPT_SHOWN = new UserKeyDefinition<boolean>(
  BILLING_MEMORY,
  "premiumTrialEndedPromptShown",
  {
    deserializer: (shown) => shown,
    clearOn: ["logout"],
  },
);

type DuePrompt =
  | { kind: "reminder"; userId: UserId; daysRemaining: number }
  | {
      kind: "ended";
      userId: UserId;
    };

/**
 * Decides when a reverse Premium trial's end is put in front of the user.
 *
 * - **Reminder.** Once for each account on a device, the first time the app is open with 3 to 5
 *   days left. In the last 2 days the trial hub carries the message instead.
 * - **Trial ended.** From the first time this client is opened after the trial ends, provided
 *   that is within 30 days of the trial ending, and for 7 days after that, until the user chooses
 *   the Free plan or buys premium. Until then it returns after each unlock, on the extension too,
 *   because locking reloads it, and each time the browser is started. An account that has bought
 *   premium, or gets it from an organization, has no trial to report and is not prompted.
 *
 * Everything this service remembers is kept on the client. Another client asks for itself.
 */
@Injectable({ providedIn: "root" })
export class PremiumTrialEndPromptService {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly stateProvider = inject(StateProvider);

  /**
   * Shows the reminder and the trial-ended prompt when they are due, for as long as this is
   * subscribed to. Subscribe from a screen that is only shown to a signed-in user with an
   * unlocked vault, so a prompt never opens over the login or lock screen.
   */
  readonly promptWhenTrialEnds$: Observable<void> = this.accountService.activeAccount$.pipe(
    switchMap((account) => (account ? this.duePrompt$(account.id) : EMPTY)),
    // One prompt at a time: nothing else opens until the user has dealt with the current one.
    exhaustMap((prompt) => from(this.showDuePrompt(prompt))),
  );

  /**
   * Shows the reminder or the trial-ended prompt if one is due, and waits for the user to close
   * it. For a client that shows its vault-entry prompts one at a time, in place of subscribing to
   * {@link promptWhenTrialEnds$}. Resolves to whether a prompt was shown.
   */
  async promptIfDue(userId: UserId): Promise<boolean> {
    const prompt = await firstValueFrom(this.duePromptOrNull$(userId));
    if (prompt == null) {
      return false;
    }
    await this.showDuePrompt(prompt);
    return true;
  }

  /**
   * Emits `true` while an ended trial still wants the user's attention: the trial has ended, this
   * client first showed that less than 7 days ago or has not shown it yet, the trial ended less
   * than 30 days ago, and the user has not chosen the Free plan on this device.
   */
  trialEndPending$(userId: UserId): Observable<boolean> {
    return combineLatest([
      this.billingAccountProfileStateService.premiumTrial$(userId),
      this.acknowledgedState(userId).state$,
      this.endFirstShownState(userId).state$,
    ]).pipe(
      switchMap(([trial, acknowledged, firstShown]) =>
        this.endPending$(trial, acknowledged, firstShown),
      ),
      distinctUntilChanged(),
    );
  }

  /**
   * Emits whether the trial chip should be shown: during the trial, and after it ends for as long
   * as {@link trialEndPending$} holds.
   */
  chipVisible$(userId: UserId): Observable<boolean> {
    return combineLatest([
      this.billingAccountProfileStateService.premiumTrial$(userId),
      this.acknowledgedState(userId).state$,
      this.endFirstShownState(userId).state$,
    ]).pipe(
      switchMap(([trial, acknowledged, firstShown]) =>
        trial?.status === PremiumTrialStatus.Active
          ? of(true)
          : this.endPending$(trial, acknowledged, firstShown),
      ),
      distinctUntilChanged(),
    );
  }

  /**
   * Opens the trial-ended prompt. If the user chooses the Free plan, records that and confirms it,
   * after which neither the prompt nor the chip is shown to this account on this device again.
   */
  async openTrialEnded(userId: UserId): Promise<void> {
    // The 7 days run from the first time the prompt is shown here, so it is recorded once.
    await this.endFirstShownState(userId).update(() => Date.now(), {
      shouldUpdate: (firstShown) => firstShown == null,
    });
    await this.endedPromptShownState(userId).update(() => true);

    const result = await firstValueFrom(
      PremiumTrialEndedDialogComponent.open(this.dialogService).closed,
    );
    if (result !== PremiumTrialEndedResult.DowngradeToFree) {
      return;
    }

    await this.acknowledgedState(userId).update(() => true);
    await firstValueFrom(PremiumTrialFreePlanDialogComponent.open(this.dialogService).closed);
  }

  private duePrompt$(userId: UserId): Observable<DuePrompt> {
    return this.duePromptOrNull$(userId).pipe(filter((prompt) => prompt != null));
  }

  private duePromptOrNull$(userId: UserId): Observable<DuePrompt | null> {
    return combineLatest([
      this.billingAccountProfileStateService.premiumTrial$(userId),
      this.acknowledgedState(userId).state$,
      this.endFirstShownState(userId).state$,
      this.reminderShownState(userId).state$,
      this.endedPromptShownState(userId).state$,
    ]).pipe(
      switchMap(([trial, acknowledged, firstShown, reminderShown, endedPromptShown]) =>
        this.endPending$(trial, acknowledged, firstShown).pipe(
          distinctUntilChanged(),
          map((endPending): DuePrompt | null => {
            if (endPending) {
              return endedPromptShown ? null : { kind: "ended", userId };
            }
            if (
              trial?.status === PremiumTrialStatus.Active &&
              !reminderShown &&
              trial.daysRemaining <= PREMIUM_TRIAL_REMINDER_DAYS &&
              trial.daysRemaining > PREMIUM_TRIAL_ALMOST_OVER_DAYS
            ) {
              return { kind: "reminder", userId, daysRemaining: trial.daysRemaining };
            }
            return null;
          }),
        ),
      ),
    );
  }

  /**
   * Opens the prompt that is due and waits for the user to close it. The reminder is recorded as
   * shown for good; the trial-ended prompt is only recorded for this start of the app.
   */
  private async showDuePrompt(prompt: DuePrompt): Promise<void> {
    if (prompt.kind === "reminder") {
      // Recorded before the dialog opens, so a second window or a quick reopen cannot show it
      // twice.
      await this.reminderShownState(prompt.userId).update(() => true);
      await firstValueFrom(
        PremiumTrialReminderDialogComponent.open(this.dialogService, {
          daysRemaining: prompt.daysRemaining,
        }).closed,
      );
      return;
    }

    await this.openTrialEnded(prompt.userId);
  }

  /**
   * Emits whether an ended trial still wants the user's attention, and `false` when its window
   * closes, so a client left open stops showing the chip without a reload.
   */
  private endPending$(
    trial: PremiumTrial | null,
    acknowledged: boolean | null,
    firstShown: number | null,
  ): Observable<boolean> {
    return defer(() => {
      if (trial?.status !== PremiumTrialStatus.Ended || acknowledged) {
        return of(false);
      }
      const windowEnd =
        firstShown == null
          ? // Not yet shown on this client: pending as long as the trial ended recently enough.
            trial.endDate.getTime() + PREMIUM_TRIAL_ENDED_MAX_AGE_DAYS * MS_PER_DAY
          : // Once shown, the user has the full window from then, whenever the trial ended.
            firstShown + PREMIUM_TRIAL_ENDED_PROMPT_DAYS * MS_PER_DAY;
      const msRemaining = windowEnd - Date.now();
      if (msRemaining <= 0) {
        return of(false);
      }
      return concat(of(true), timer(Math.min(msRemaining, MAX_RECHECK_MS)).pipe(ignoreElements()));
    }).pipe(
      repeat(),
      takeWhile((pending) => pending, true),
    );
  }

  private acknowledgedState(userId: UserId) {
    return this.stateProvider.getUser(userId, PREMIUM_TRIAL_END_ACKNOWLEDGED);
  }

  private endFirstShownState(userId: UserId) {
    return this.stateProvider.getUser(userId, PREMIUM_TRIAL_END_FIRST_SHOWN);
  }

  private endedPromptShownState(userId: UserId) {
    return this.stateProvider.getUser(userId, PREMIUM_TRIAL_ENDED_PROMPT_SHOWN);
  }

  private reminderShownState(userId: UserId) {
    return this.stateProvider.getUser(userId, PREMIUM_TRIAL_REMINDER_SHOWN);
  }
}
