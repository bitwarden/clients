import { NgZone } from "@angular/core";
import { Observable } from "rxjs";

import { PamRevealedCipherService } from "@bitwarden/bit-pam";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessageSender } from "@bitwarden/common/platform/messaging";
import { StateProvider } from "@bitwarden/common/platform/state";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/**
 * {@link PamRevealedCipherService} for an Angular page. Lease updates and lapses arrive outside the
 * zone (as `chrome.storage` events in the popup, off a timer on the web), so every reader re-enters
 * it here.
 */
export class ZonedPamRevealedCipherService extends PamRevealedCipherService {
  constructor(
    stateProvider: StateProvider,
    authService: AuthService,
    cipherService: CipherService,
    messageSender: MessageSender,
    logService: LogService,
    private readonly ngZone: NgZone,
  ) {
    super(stateProvider, authService, cipherService, messageSender, logService);
  }

  override revealed$(userId: UserId): Observable<ReadonlyMap<CipherId, CipherView>> {
    return super.revealed$(userId).pipe(
      (source) =>
        new Observable<ReadonlyMap<CipherId, CipherView>>((subscriber) =>
          source.subscribe({
            next: (value) => this.ngZone.run(() => subscriber.next(value)),
            error: (error: unknown) => this.ngZone.run(() => subscriber.error(error)),
            complete: () => this.ngZone.run(() => subscriber.complete()),
          }),
        ),
    );
  }
}
