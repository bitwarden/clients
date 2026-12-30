import { DestroyRef, inject, Injectable } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import {
  combineLatest,
  concatMap,
  defer,
  distinctUntilChanged,
  EMPTY,
  finalize,
  map,
  Observable,
  switchMap,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { LogoutService } from "@bitwarden/common/auth/logout";
import {
  SYNC_REPLAY_WARNING,
  SyncReplayWarning,
} from "@bitwarden/common/key-management/state-definitions";
import { StateProvider } from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";

import {
  SyncReplayWarningDialogComponent,
  SyncReplayWarningResult,
} from "./sync-replay-warning-dialog.component";

/**
 * Shows {@link SyncReplayWarningDialogComponent} when a sync of the active account was refused as a
 * replay.
 *
 * The sync service records the refusal in state instead of opening the dialog. In the browser
 * extension it syncs in the background, where no popup may be open to show one.
 *
 *   sync service ──Pending──▶ SYNC_REPLAY_WARNING ──▶ this service ──▶ dialog
 *                                     ▲                                  │
 *                                     └────────────Ignored───────────────┘
 */
@Injectable({ providedIn: "root" })
export class SyncReplayWarningService {
  private readonly accountService = inject(AccountService);
  private readonly authService = inject(AuthService);
  private readonly dialogService = inject(DialogService);
  private readonly logoutService = inject(LogoutService);
  private readonly logService = inject(LogService);
  private readonly router = inject(Router);
  private readonly stateProvider = inject(StateProvider);
  private readonly destroyRef = inject(DestroyRef);

  /** Starts watching for refused syncs. Call once, at startup. */
  init(): void {
    this.accountService.activeAccount$
      .pipe(
        map((account) => account?.id),
        distinctUntilChanged(),
        switchMap((userId) => (userId == null ? EMPTY : this.warnWhenPending$(userId))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  /** Keeps the dialog open while the user is unlocked and has a pending warning. */
  private warnWhenPending$(userId: UserId): Observable<never> {
    return combineLatest([
      this.authService.authStatusFor$(userId),
      this.stateProvider.getUserState$(SYNC_REPLAY_WARNING, userId),
    ]).pipe(
      map(
        ([status, warning]) =>
          status === AuthenticationStatus.Unlocked && warning === SyncReplayWarning.Pending,
      ),
      distinctUntilChanged(),
      switchMap((shouldWarn) => (shouldWarn ? this.warn$(userId) : EMPTY)),
    );
  }

  /**
   * Opens the dialog on subscribe and closes it on unsubscribe, e.g. when the account locks.
   *
   * Opens it again when it closes without a choice, e.g. through `DialogService.closeAll()`, or when
   * the choice fails.
   */
  private warn$(userId: UserId): Observable<never> {
    return defer(() => {
      const dialog = SyncReplayWarningDialogComponent.open(this.dialogService);

      return dialog.closed.pipe(
        concatMap((result) => this.handleResult(result, userId)),
        concatMap((handled) => (handled ? EMPTY : this.warn$(userId))),
        finalize(() => void dialog.close()),
      );
    });
  }

  /** Returns whether the user made a choice and it succeeded. */
  private async handleResult(
    result: SyncReplayWarningResult | undefined,
    userId: UserId,
  ): Promise<boolean> {
    try {
      switch (result) {
        case SyncReplayWarningResult.LogOut:
          await this.logoutService.logout(userId, "userInitiated");
          // The root guard routes to the next active account, or to login.
          await this.router.navigate(["/"]);
          return true;
        case SyncReplayWarningResult.Ignore:
          await this.stateProvider.setUserState(
            SYNC_REPLAY_WARNING,
            SyncReplayWarning.Ignored,
            userId,
          );
          return true;
        default:
          return false;
      }
    } catch (error) {
      this.logService.error("[SyncReplayWarning] Failed to handle the user's choice", error);
      return false;
    }
  }
}
