import { distinctUntilChanged, map, Observable, of, switchMap } from "rxjs";

import { SyncCipherNotification } from "@bitwarden/common/models/response/notification.response";
// eslint-disable-next-line no-restricted-imports -- the background's sync service, as in main.background.ts
import { DefaultSyncService } from "@bitwarden/common/platform/sync/internal";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/services/cipher.service";
import { CipherDecryptionKeys } from "@bitwarden/key-management";

import { Context, FakeExtension } from "../../../../spec/fake-extension/fake-extension";

import { FakeServer } from "./fake-server";
import { ContextServices } from "./service-factory";
import { editedView, FOLDER, itemId, USER } from "./test-data";
import { ViewRecorder } from "./view-recorder";

/**
 * What a user or the extension does in one context. Every action starts at once and returns a
 * promise; `CipherRaceHarness.finish` runs the clock until it is done.
 */
export class RaceContext {
  /** `cipherListViewsIncludingRestricted$`, which the vault list shows. */
  readonly listViews: ViewRecorder;
  /** `cipherViews$`, which the item view and autofill use. */
  readonly fullViews: ViewRecorder;
  readonly cipherService: CipherService;

  /** Create it inside `context`. */
  constructor(
    private readonly extension: FakeExtension,
    readonly context: Context,
    protected readonly services: ContextServices,
  ) {
    const { cipherService } = services;
    this.cipherService = cipherService;
    this.listViews = new ViewRecorder(
      this.forActiveUser((userId) => cipherService.cipherListViewsIncludingRestricted$(userId)),
    );
    this.fullViews = new ViewRecorder(
      this.forActiveUser((userId) => cipherService.cipherViews$(userId)),
    );
  }

  get name(): string {
    return `${this.context.kind} ${this.context.id}`;
  }

  /** Starts `action` in this context. */
  start<T>(action: () => Promise<T>): Promise<T> {
    const started = this.extension.run(this.context, action);
    // The test looks at the outcome later, or not at all once the context is closed.
    started.catch(() => {});
    return started;
  }

  sync(): Promise<unknown> {
    return this.start(() => this.services.syncService.fullSync(true));
  }

  create(item: number): Promise<unknown> {
    return this.start(() => this.cipherService.createWithServer(editedView(item), USER));
  }

  save(item: number): Promise<unknown> {
    return this.start(() => this.cipherService.updateWithServer(editedView(item), USER));
  }

  moveToFolder(item: number): Promise<unknown> {
    return this.start(() => this.cipherService.moveManyWithServer([itemId(item)], FOLDER, USER));
  }

  delete(item: number): Promise<unknown> {
    return this.start(() => this.cipherService.deleteWithServer(itemId(item), USER));
  }

  deleteMany(...items: number[]): Promise<unknown> {
    return this.start(() => this.cipherService.deleteManyWithServer(items.map(itemId), USER));
  }

  trash(item: number): Promise<unknown> {
    return this.start(() => this.cipherService.softDeleteWithServer(itemId(item), USER));
  }

  trashMany(...items: number[]): Promise<unknown> {
    return this.start(() => this.cipherService.softDeleteManyWithServer(items.map(itemId), USER));
  }

  restore(item: number): Promise<unknown> {
    return this.start(() => this.cipherService.restoreWithServer(itemId(item), USER));
  }

  restoreMany(...items: number[]): Promise<unknown> {
    return this.start(() => this.cipherService.restoreManyWithServer(items.map(itemId), USER));
  }

  /** Updates the last used date, as autofill does. */
  use(item: number): Promise<unknown> {
    return this.start(() => this.cipherService.updateLastUsedDate(itemId(item), USER));
  }

  clearViews(): Promise<unknown> {
    return this.start(() => this.cipherService.clearCache(USER));
  }

  /** Tells this context's services that the keys changed. `null` for a locked account. */
  publishKeys(userId: UserId, keys: CipherDecryptionKeys | null): void {
    this.extension.run(this.context, () => this.services.keys.get(userId)!.next(keys));
  }

  private forActiveUser<T>(views$: (userId: UserId) => Observable<T | null>): Observable<T | null> {
    return this.services.accountService.activeAccount$.pipe(
      map((account) => account?.id),
      distinctUntilChanged(),
      switchMap((userId) => {
        if (userId == null) {
          return of(null);
        }
        return views$(userId);
      }),
    );
  }
}

export class PopupContext extends RaceContext {}

export class BackgroundContext extends RaceContext {
  constructor(
    extension: FakeExtension,
    context: Context,
    services: ContextServices,
    private readonly server: FakeServer,
  ) {
    super(extension, context, services);
  }

  /** Fetches and stores the item a server notification names. */
  receive(notification: SyncCipherNotification): Promise<unknown> {
    const syncService = this.services.syncService as DefaultSyncService;
    return this.start(() => syncService.syncUpsertCipher(notification, true, USER));
  }

  /** Changes an item on the server and receives the notification for it. */
  receiveChange(item: number): Promise<unknown> {
    return this.receive(this.server.change(item));
  }

  /** Stores the server's copy of `items`. */
  store(...items: number[]): Promise<unknown> {
    const ciphers = items.map((item) => this.server.cipherData(item));
    return this.start(() => this.cipherService.upsert(ciphers, USER));
  }

  /** Replaces all stored items of an account with the server's. */
  replaceAll(userId: UserId = USER): Promise<unknown> {
    const ciphers = this.server.allCipherData(userId);
    return this.start(() => this.cipherService.replace(ciphers, userId));
  }

  /** Stores the folder, favorite and archive state the server has for `item`. */
  storeUserFields(item: number): Promise<unknown> {
    const { folderId, favorite, archivedDate } = this.server.cipherData(item);
    const fields = { folderId, favorite, archivedDate };
    return this.start(() => this.cipherService.updateUserFields(itemId(item), fields, USER));
  }

  /** Moves a stored item to the trash, without the server. */
  trashStored(item: number, userId: UserId): Promise<unknown> {
    return this.start(() => this.cipherService.softDelete(itemId(item), userId));
  }

  /** Deletes a stored item, without the server. */
  deleteStored(item: number, userId: UserId): Promise<unknown> {
    return this.start(() => this.cipherService.delete(itemId(item), userId));
  }

  addAccounts(userIds: UserId[]): Promise<unknown> {
    return this.start(async () => {
      for (const userId of userIds) {
        await this.services.accountService.addAccount(userId, mockAccountInfoWith());
      }
    });
  }

  switchAccount(userId: UserId): Promise<unknown> {
    return this.start(() => this.services.accountService.switchAccount(userId));
  }
}
