import { inject, Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { FingerprintDialogComponent } from "@bitwarden/angular/auth/fingerprint-dialog";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
// Same fingerprint call as the showFingerprintPhrase handler in AppComponent; no new crypto.
// eslint-disable-next-line no-restricted-imports
import { LegacyCompatKeyService } from "@bitwarden/legacy-crypto";

/**
 * Opens the account fingerprint phrase dialog for the active user.
 *
 * Holds the logic behind the `showFingerprintPhrase` message handler in AppComponent so the
 * Settings page and the Account menu can share one implementation.
 */
@Injectable({ providedIn: "root" })
export class FingerprintPhraseService {
  private readonly accountService = inject(AccountService);
  private readonly keyService = inject(KeyService);
  private readonly legacyCompatKeyService = inject(LegacyCompatKeyService);
  private readonly dialogService = inject(DialogService);
  private readonly logService = inject(LogService);

  /** The fingerprint phrase of `userId`, default the active user, or undefined without a public key. */
  async phrase(userId?: UserId): Promise<string[] | undefined> {
    userId ??= await firstValueFrom(getUserId(this.accountService.activeAccount$));
    const publicKey = await firstValueFrom(this.keyService.userPublicKey$(userId));
    if (publicKey == null) {
      this.logService.error(
        "[FingerprintPhraseService] No public key available; fingerprint can't be displayed.",
      );
      return undefined;
    }
    return this.legacyCompatKeyService.getFingerprint(userId, publicKey);
  }

  async open(): Promise<void> {
    const fingerprint = await this.phrase();
    if (fingerprint == null) {
      return;
    }
    const dialogRef = FingerprintDialogComponent.open(this.dialogService, { fingerprint });
    await firstValueFrom(dialogRef.closed);
  }
}
