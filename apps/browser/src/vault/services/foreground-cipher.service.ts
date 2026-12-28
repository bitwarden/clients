import {
  filter,
  map,
  merge,
  Observable,
  startWith,
  Subject,
  switchMap,
  takeUntil,
  timer,
} from "rxjs";

import { MessageListener } from "@bitwarden/common/platform/messaging";
import { UserId } from "@bitwarden/common/types/guid";
import {
  CipherService,
  CLEARED_VIEWS_RECOVERY_MS,
} from "@bitwarden/common/vault/services/cipher.service";
import { perUserCache$ } from "@bitwarden/common/vault/utils/observable-utilities";
import { CipherListView } from "@bitwarden/sdk-internal";

import { BrowserApi } from "../../platform/browser/browser-api";

export const GET_CIPHER_LIST_VIEWS = "getCipherListViews";

/** What the background's `ListViewsAnnouncerService` sends each time its list views change. */
export const CIPHER_LIST_VIEWS_CHANGED = "cipherListViewsChanged";

/**
 * The popup's cipher service. Takes the list views from the background, which already
 * decrypted them, instead of decrypting the whole vault again on every popup open.
 */
export class ForegroundCipherService extends CipherService {
  private readonly clearListViews$ = new Subject<UserId | null>();
  private readonly refetchListViews$ = new Subject<UserId>();
  private readonly announced$ = this.messageListener.allMessages$.pipe(
    filter((message) => message.command === CIPHER_LIST_VIEWS_CHANGED),
  );

  constructor(
    private readonly messageListener: MessageListener,
    ...cipherServiceArgs: ConstructorParameters<typeof CipherService>
  ) {
    super(...cipherServiceArgs);
  }

  // Fetches when opened and whenever the background announces new list views, so the popup
  // never asks before the background caught up with a change.
  override cipherListViewsIncludingRestricted$ = perUserCache$(
    (userId: UserId) =>
      merge(
        this.announced$,
        // A write that clears and then fails changes nothing in the background, so no
        // announcement follows.
        this.refetchListViews$.pipe(filter((failedUserId) => failedUserId === userId)),
        this.clearedWithoutAnnouncement$(userId),
      ).pipe(
        startWith(null),
        switchMap(() =>
          BrowserApi.sendMessageWithResponse<{ result: CipherListView[] }>(GET_CIPHER_LIST_VIEWS, {
            userId,
          }),
        ),
        // No answer, e.g. from a background still starting after a restart, is not ready yet;
        // the background announces its list views once it has decrypted them.
        map((response) => response?.result ?? null),
      ),
    this.clearListViews$,
  );

  /**
   * Emits when the popup dropped its list views and the background announced no new ones, e.g. after
   * a save that changed nothing.
   */
  private clearedWithoutAnnouncement$(userId: UserId): Observable<unknown> {
    return this.clearListViews$.pipe(
      filter((clearedUserId) => clearedUserId === userId || clearedUserId === null),
      switchMap(() => timer(CLEARED_VIEWS_RECOVERY_MS).pipe(takeUntil(this.announced$))),
    );
  }

  /** Drops the popup's copy of the list views too. */
  override async clearCache(userId?: UserId): Promise<void> {
    this.clearListViews$.next(userId ?? null);
    await super.clearCache(userId);
  }

  /** Fetches the list views again, which the base clear before the write dropped. */
  protected override onWriteFailed(userId: UserId): void {
    super.onWriteFailed(userId);
    this.refetchListViews$.next(userId);
  }
}
