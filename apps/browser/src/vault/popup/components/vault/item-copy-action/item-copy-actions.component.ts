import { AsyncPipe } from "@angular/common";
import { Component, computed, input, inject } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { combineLatest, firstValueFrom, map, Observable, of, switchMap } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { RestrictedCipherPolicy } from "@bitwarden/common/vault/utils/restricted-cipher-policy";
import { IconButtonModule, ItemModule } from "@bitwarden/components";
import {
  REVEALABLE_CIPHERS,
  RevealableCiphers,
  VaultCopyButtonsService,
  VaultItemCopyActionsComponent,
} from "@bitwarden/vault";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-item-copy-actions",
  templateUrl: "item-copy-actions.component.html",
  imports: [VaultItemCopyActionsComponent, AsyncPipe, IconButtonModule, ItemModule, JslibModule],
})
export class ItemCopyActionsComponent {
  private readonly accountService = inject(AccountService);
  private readonly revealedCipherService = inject(RevealedCipherService);
  private readonly revealableCiphers = inject<RevealableCiphers>(REVEALABLE_CIPHERS, {
    optional: true,
  });

  protected showQuickCopyActions$ = inject(VaultCopyButtonsService).showQuickCopyActions$;

  readonly cipher = input.required<CipherViewLike>();

  /** A restricted cipher without a revealed view has nothing to copy. */
  protected readonly restricted = computed(() =>
    RestrictedCipherPolicy.isRestricted(this.cipher()),
  );

  /**
   * A restricted cipher the user may reveal now. Which fields it holds is unknown until it is
   * revealed, so it offers one action that reveals it, and the row then shows its copy actions.
   */
  protected readonly revealable = this.hasCipher((userId) =>
    this.revealableCiphers?.revealable$(userId),
  );

  /** True while the cipher is being revealed, here or by the row's fill or menu. */
  protected readonly revealing = this.hasCipher((userId) =>
    this.revealableCiphers?.revealing$?.(userId),
  );

  protected async reveal() {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    await this.revealedCipherService.getOrReveal(userId, this.cipher().id as CipherId);
  }

  /** Whether the set `ids$` gives for the active user holds this cipher. False without one. */
  private hasCipher(ids$: (userId: UserId) => Observable<ReadonlySet<CipherId>> | undefined) {
    return toSignal(
      combineLatest([
        toObservable(this.cipher),
        this.accountService.activeAccount$.pipe(getUserId),
      ]).pipe(
        switchMap(([cipher, userId]) =>
          (ids$(userId) ?? of(new Set<CipherId>())).pipe(
            map((ids) => ids.has(cipher.id as CipherId)),
          ),
        ),
      ),
      { initialValue: false },
    );
  }
}
