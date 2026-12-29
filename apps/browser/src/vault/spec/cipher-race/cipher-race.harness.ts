import { UserId } from "@bitwarden/common/types/guid";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { CLEARED_VIEWS_RECOVERY_MS } from "@bitwarden/common/vault/services/cipher.service";
import { ENCRYPTED_CIPHERS } from "@bitwarden/common/vault/services/key-state/ciphers.state";

import {
  Backend,
  Channel,
  ChannelPause,
  ContextKind,
  FakeExtension,
} from "../../../../spec/fake-extension/fake-extension";

import { FakeCrypto } from "./fake-crypto";
import { FakeServer } from "./fake-server";
import { PausableStep, Step, StepPause } from "./pause";
import { BackgroundContext, PopupContext, RaceContext } from "./race-context";
import { ServiceFactory } from "./service-factory";
import {
  itemId,
  ItemSummary,
  OTHER_USER,
  OTHER_USER_ITEM,
  START_TIME,
  summarize,
  USER,
  USERS,
} from "./test-data";

/** Long enough for all work that is not paused, far below the recovery time. */
const SETTLE_MS = 100;
/** The background recovers first, then the popup. */
const RECOVERY_MS = 2 * CLEARED_VIEWS_RECOVERY_MS + 1000;
const RECOVERY_STEP_MS = 10;
const FINISH_LIMIT_MS = 4000;

/**
 * The background and any number of popups, each with the cipher, sync, state and storage services
 * the extension builds, talking through a {@link FakeExtension}. Decryption, keys, the SDK's server
 * writes and the API are fakes that can be paused.
 *
 *   popup                                        background
 *   ForegroundCipherService ── getCipherListViews ──▶ RuntimeBackground ──▶ CipherService
 *          ▲                                                                    │
 *          └──────────── cipherListViewsChanged ◀── ListViewsAnnouncerService ◀─┘
 *   ForegroundSyncService ───────── doFullSync ──▶ SyncServiceListener ──▶ DefaultSyncService
 *   ForegroundMemoryStorageService ──── port ────▶ session or memory storage
 *
 * Time stands still between calls. Actions only start work: {@link finish} runs the clock until
 * they are done.
 */
export class CipherRaceHarness {
  readonly server: FakeServer;
  readonly popups: PopupContext[] = [];
  background: BackgroundContext;

  private readonly extension: FakeExtension;
  private readonly crypto: FakeCrypto;
  private readonly factory: ServiceFactory;
  private readonly steps: Record<Step, PausableStep> = {
    [Step.Decrypt]: new PausableStep(),
    [Step.ServerWrite]: new PausableStep(),
    [Step.ApiReply]: new PausableStep(),
  };
  private activeUser = USER;

  private constructor(readonly backend: Backend) {
    this.extension = new FakeExtension(backend);
    this.extension.install();
    jest.setSystemTime(START_TIME);

    this.server = new FakeServer(this.steps[Step.ApiReply]);
    this.crypto = new FakeCrypto(this.steps[Step.Decrypt]);
    this.factory = new ServiceFactory(
      backend,
      this.server,
      this.crypto,
      this.steps[Step.ServerWrite],
    );
    this.background = this.startBackground(0);
  }

  /** Starts the background with `items` on the server and on disk. No popup is open. */
  static async create(backend: Backend, items: number[] = [1, 2]): Promise<CipherRaceHarness> {
    const harness = new CipherRaceHarness(backend);
    for (const item of items) {
      harness.server.save(itemId(item), USER);
    }
    harness.server.save(itemId(OTHER_USER_ITEM), OTHER_USER);

    await harness.addAccounts();
    for (const userId of USERS) {
      await harness.finish(harness.background.replaceAll(userId));
    }
    await harness.settle();
    return harness;
  }

  dispose(): void {
    for (const { context } of [this.background, ...this.popups]) {
      this.extension.close(context);
    }
    this.extension.dispose();
  }

  // -- Contexts --

  /** Opens a popup and waits until it shows what it can. */
  async openPopup(): Promise<PopupContext> {
    const popup = this.startPopup();
    await this.settle();
    return popup;
  }

  startPopup(): PopupContext {
    const context = this.extension.open(ContextKind.Popup);
    const popup = this.extension.run(
      context,
      () => new PopupContext(this.extension, context, this.factory.createPopup()),
    );
    this.popups.push(popup);
    return popup;
  }

  closePopup(popup: PopupContext): void {
    this.extension.close(popup.context);
    this.popups.splice(this.popups.indexOf(popup), 1);
  }

  /**
   * Ends the service worker and starts a new one. Storage survives. Chrome only.
   *
   * `handlersAfterMs` delays what answers the popup: one that opens meanwhile gets no list views.
   */
  restartBackground(handlersAfterMs = 0): void {
    if (this.backend !== Backend.Chrome) {
      throw new Error("Only an MV3 service worker restarts");
    }

    this.extension.close(this.background.context);
    this.background = this.startBackground(handlersAfterMs);
  }

  // -- Time --

  /** Runs the clock until all `actions` are done. Throws if one failed or waits on a pause. */
  async finish(...actions: Promise<unknown>[]): Promise<void> {
    let isDone = false;
    const results = Promise.allSettled(actions).finally(() => (isDone = true));

    for (let passed = 0; !isDone; passed++) {
      if (passed > FINISH_LIMIT_MS) {
        throw new Error("The actions did not finish; is something they need paused?");
      }
      await this.extension.advance(1);
    }

    for (const result of await results) {
      if (result.status === "rejected") {
        throw result.reason;
      }
    }
  }

  /** Finishes all work that is not paused, without reaching the recovery time. */
  async settle(): Promise<void> {
    await this.extension.advance(SETTLE_MS);
  }

  async advance(ms: number): Promise<void> {
    await this.extension.advance(ms);
  }

  // -- Pauses and failures --

  /** Holds back every call of `step` until the returned pause ends. */
  pause(step: Step): StepPause {
    return this.steps[step].pause();
  }

  /** Holds back every delivery of `channel` until the returned pause ends. */
  pauseChannel(channel: Channel): ChannelPause {
    return this.extension.pause(channel);
  }

  /** Makes the next call of `step` fail. */
  failNext(step: Step): void {
    this.steps[step].failNext();
  }

  // -- Accounts --

  /** How many decrypts started in all contexts. */
  get decrypts(): number {
    return this.crypto.decrypts;
  }

  isUnlocked(userId: UserId): boolean {
    return this.crypto.isUnlocked(userId);
  }

  /** In the order of `LockService.wipeDecryptedState`: the cache goes first, then the keys. */
  lock(): Promise<unknown> {
    return this.background.start(async () => {
      await this.background.cipherService.clearCache(USER);
      this.crypto.lock(USER);
      this.publishKeys(USER);
    });
  }

  unlock(): void {
    if (this.isUnlocked(USER)) {
      return;
    }

    this.crypto.unlock(USER);
    this.publishKeys(USER);
  }

  switchAccount(userId: UserId): Promise<unknown> {
    this.activeUser = userId;
    return this.background.switchAccount(userId);
  }

  // -- Checks --

  /** The active account's items on disk. */
  async itemsOnDisk(): Promise<ItemSummary[]> {
    const key = ENCRYPTED_CIPHERS.buildKey(this.activeUser);
    const reading = new Promise<Record<string, { value: string }>>((resolve) =>
      this.extension.chrome.storage.local.get(key, resolve),
    );
    await this.finish(reading);

    const stored = (await reading)[key]?.value ?? "{}";
    const ciphers = Object.values(JSON.parse(stored) as Record<string, CipherData>);
    return ciphers.map(({ id, name, folderId }) => summarize(id, name, folderId)).sort();
  }

  /** Every open context shows the items on disk, without help from the recovery timer. */
  async expectViewsMatchDisk(): Promise<void> {
    this.expectNothingPaused();
    await this.settle();
    this.expectStreamsAlive();

    const items = await this.itemsOnDisk();
    const actual: Record<string, ItemSummary[] | null | undefined> = {};
    const expected: Record<string, ItemSummary[]> = {};
    for (const { name, listViews, fullViews } of this.contexts) {
      actual[`${name} list views`] = listViews.latest;
      actual[`${name} full views`] = fullViews.latest;
      expected[`${name} list views`] = items;
      expected[`${name} full views`] = items;
    }
    expect(actual).toEqual(expected);
  }

  /** Like {@link expectViewsMatchDisk}, once the {@link CLEARED_VIEWS_RECOVERY_MS} timers ran. */
  async expectViewsMatchDiskAfterRecovery(): Promise<void> {
    this.expectNothingPaused();
    await this.extension.advance(RECOVERY_MS, RECOVERY_STEP_MS);
    await this.expectViewsMatchDisk();
  }

  /**
   * The background has no views, not even after the recovery time. A popup keeps its views until
   * the process reload.
   */
  async expectNoViewsInBackground(): Promise<void> {
    this.expectNothingPaused();
    await this.extension.advance(RECOVERY_MS, RECOVERY_STEP_MS);
    this.expectStreamsAlive();

    const { listViews, fullViews } = this.background;
    expect({ list: listViews.latest, full: fullViews.latest }).toEqual({ list: null, full: null });
  }

  async expectDiskMatchesServer(): Promise<void> {
    expect(await this.itemsOnDisk()).toEqual(this.server.items(this.activeUser));
  }

  private expectStreamsAlive(): void {
    for (const { listViews, fullViews } of this.contexts) {
      for (const { error, completed } of [listViews, fullViews]) {
        expect({ error, completed }).toEqual({ error: undefined, completed: false });
      }
    }
  }

  private expectNothingPaused(): void {
    const pausedSteps = Object.values(Step).filter((step) => this.steps[step].isPaused);
    const pausedChannels = Object.values(Channel).filter((channel) =>
      this.extension.isPaused(channel),
    );
    const paused = [...pausedSteps, ...pausedChannels];
    if (paused.length > 0) {
      throw new Error(`Still paused: ${paused.join(", ")}`);
    }
  }

  // -- Setup --

  private get contexts(): RaceContext[] {
    return [this.background, ...this.popups];
  }

  private startBackground(handlersAfterMs: number): BackgroundContext {
    const context = this.extension.open(ContextKind.Background);
    return this.extension.run(context, () => {
      const services = this.factory.createBackground(handlersAfterMs);
      return new BackgroundContext(this.extension, context, services, this.server);
    });
  }

  private async addAccounts(): Promise<void> {
    await this.finish(this.background.addAccounts(USERS));
    await this.finish(this.background.switchAccount(USER));
  }

  /** Tells every context which keys it has now. */
  private publishKeys(userId: UserId): void {
    for (const context of this.contexts) {
      context.publishKeys(userId, this.crypto.keysOf(userId));
    }
  }
}
