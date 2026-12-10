import { Dialog as CdkDialog } from "@angular/cdk/dialog";
import { NavigationEnd, Router } from "@angular/router";
import {
  combineLatest,
  distinctUntilChanged,
  EMPTY,
  exhaustMap,
  filter,
  firstValueFrom,
  map,
  Observable,
  switchMap,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { PasskeyReviewService } from "@bitwarden/common/auth/passkey-review";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";

import { PasskeyReviewNavigationService } from "./passkey-review-navigation.service";
import {
  PasskeyReviewPromptComponent,
  PasskeyReviewPromptResult,
} from "./passkey-review-prompt.component";
import { PasskeyReviewPromptService } from "./passkey-review-prompt.service";

/**
 * Vault pages where the prompt can show. The browser extension's autofill tab is not included, so
 * that the prompt does not interrupt autofill.
 */
const PROMPT_ROUTES = ["/vault", "/tabs/vault"];

export class DefaultPasskeyReviewPromptService implements PasskeyReviewPromptService {
  constructor(
    private accountService: AccountService,
    private authService: AuthService,
    private syncService: SyncService,
    private configService: ConfigService,
    private passkeyReviewService: PasskeyReviewService,
    private passkeyReviewNavigationService: PasskeyReviewNavigationService,
    private dialogService: DialogService,
    private cdkDialog: CdkDialog,
    private logService: LogService,
    private router: Router,
  ) {
    const promptRoute$: Observable<boolean> = this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => PROMPT_ROUTES.includes(event.urlAfterRedirects.split(/[?#]/)[0])),
    );

    this.accountService.activeAccount$
      .pipe(
        map((account) => account?.id ?? null),
        distinctUntilChanged(),
        switchMap((userId) => {
          if (userId == null) {
            return EMPTY;
          }

          return combineLatest([
            this.configService.getFeatureFlag$(FeatureFlag.PM48413_WebAuthnCredentialNotice),
            this.authService.authStatusFor$(userId),
            this.syncService.lastSync$(userId).pipe(filter((lastSync) => lastSync != null)),
            promptRoute$,
          ]).pipe(
            filter(
              ([enabled, authStatus, _lastSync, onPromptRoute]) =>
                enabled && authStatus === AuthenticationStatus.Unlocked && onPromptRoute,
            ),
            // Ignore new triggers while a check or a prompt is in progress.
            exhaustMap(() => this.promptIfNeeded(userId)),
          );
        }),
      )
      .subscribe();
  }

  async promptIfNeeded(userId: UserId): Promise<void> {
    try {
      const target = await this.passkeyReviewService.getReviewTarget(userId);
      if (target == null) {
        return;
      }

      // Wait for other dialogs, such as the encrypted migration prompt, so that dialogs do not stack.
      await firstValueFrom(this.cdkDialog.afterAllClosed);
      if (!(await this.canPrompt(userId))) {
        return;
      }

      const dialogRef = PasskeyReviewPromptComponent.open(this.dialogService);
      const result = await firstValueFrom(dialogRef.closed);

      // A dialog closed without a choice, for example by a lock, saves nothing. The prompt shows
      // again after the next login or unlock.
      if (result === PasskeyReviewPromptResult.Review) {
        await this.passkeyReviewNavigationService.openManagementPage(target);
      } else if (result === PasskeyReviewPromptResult.RemindLater) {
        await this.passkeyReviewService.remindLater(userId);
      }
    } catch (e) {
      this.logService.error("[PasskeyReviewPromptService] Failed to prompt for passkey review.", e);
    }
  }

  /** Whether the user is still the active, unlocked user, which can change while dialogs are open. */
  private async canPrompt(userId: UserId): Promise<boolean> {
    const activeAccount = await firstValueFrom(this.accountService.activeAccount$);
    const authStatus = await firstValueFrom(this.authService.authStatusFor$(userId));
    return activeAccount?.id === userId && authStatus === AuthenticationStatus.Unlocked;
  }
}
