import { mock } from "jest-mock-extended";
import { BehaviorSubject, distinctUntilChanged, map, Observable, of, switchMap } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { AccountServiceImplementation } from "@bitwarden/common/auth/services/account.service";
import { DefaultActiveUserAccessor } from "@bitwarden/common/auth/services/default-active-user.accessor";
import { KeyConnectorService } from "@bitwarden/common/key-management/key-connector/abstractions/key-connector.service";
import { SyncCipherNotification } from "@bitwarden/common/models/response/notification.response";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import {
  AbstractStorageService,
  ObservableStorageService,
} from "@bitwarden/common/platform/abstractions/storage.service";
import { MessageListener } from "@bitwarden/common/platform/messaging";
// eslint-disable-next-line no-restricted-imports -- the background's sync service, as in main.background.ts
import { DefaultSyncService } from "@bitwarden/common/platform/sync/internal";
import { SyncResponse } from "@bitwarden/common/platform/sync/sync.response";
import { makeSymmetricCryptoKey, mockAccountInfoWith } from "@bitwarden/common/spec";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherEncryptionService } from "@bitwarden/common/vault/abstractions/cipher-encryption.service";
import { CipherSdkService } from "@bitwarden/common/vault/abstractions/cipher-sdk.service";
import { CipherService as CipherServiceAbstraction } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherResponse } from "@bitwarden/common/vault/models/response/cipher.response";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  CipherService,
  CLEARED_VIEWS_RECOVERY_MS,
} from "@bitwarden/common/vault/services/cipher.service";
import { ENCRYPTED_CIPHERS } from "@bitwarden/common/vault/services/key-state/ciphers.state";
import { CipherDecryptionKeys, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports -- LocalBackedSessionStorageService takes these
import {
  EncryptService,
  EncString,
  KeyGenerationService,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";
import { CipherListView } from "@bitwarden/sdk-internal";
import { StateProvider } from "@bitwarden/state";
import {
  DefaultActiveUserStateProvider,
  DefaultGlobalStateProvider,
  DefaultSingleUserStateProvider,
  DefaultStateEventRegistrarService,
  DefaultStateProvider,
  InlineDerivedStateProvider,
} from "@bitwarden/state-internal";

import {
  Backend,
  Channel,
  Context,
  ContextKind,
  FakeExtension,
} from "../../../spec/fake-extension.spec-util";
import RuntimeBackground from "../../background/runtime.background";
// eslint-disable-next-line no-restricted-imports -- the sender both contexts use
import { ChromeMessageSender } from "../../platform/messaging/chrome-message.sender";
import BrowserLocalStorageService from "../../platform/services/browser-local-storage.service";
import BrowserMemoryStorageService from "../../platform/services/browser-memory-storage.service";
import { LocalBackedSessionStorageService } from "../../platform/services/local-backed-session-storage.service";
import { BackgroundMemoryStorageService } from "../../platform/storage/background-memory-storage.service";
import { BrowserStorageServiceProvider } from "../../platform/storage/browser-storage-service.provider";
import { ForegroundMemoryStorageService } from "../../platform/storage/foreground-memory-storage.service";
import { ForegroundSyncService } from "../../platform/sync/foreground-sync.service";
import { SyncServiceListener } from "../../platform/sync/sync-service.listener";
import { fromChromeRuntimeMessaging } from "../../platform/utils/from-chrome-runtime-messaging";
import { ListViewsAnnouncerService } from "../background/list-views-announcer.service";
import { ForegroundCipherService } from "../services/foreground-cipher.service";

/** Work the harness can hold, next to the {@link Channel}s of the fake extension. */
export const Gate = Object.freeze({
  Decrypt: "decrypt",
  ServerWrite: "serverWrite",
  Api: "api",
} as const);
export type Gate = (typeof Gate)[keyof typeof Gate];

export const Outcome = Object.freeze({ Succeed: "succeed", Fail: "fail" } as const);
export type Outcome = (typeof Outcome)[keyof typeof Outcome];

/** Whether views may come back through the {@link CLEARED_VIEWS_RECOVERY_MS} timer. */
export const Recovery = Object.freeze({ Prompt: "prompt", Eventual: "eventual" } as const);
export type Recovery = (typeof Recovery)[keyof typeof Recovery];

export const USER = "8a2c39a4-6f7e-4d4b-9a5b-1c2d3e4f5a6b" as UserId;
export const OTHER_USER = "1f0e9d8c-7b6a-4958-8473-625140392817" as UserId;
export const FOLDER = "5d3b1f7e-9c2a-4e6d-8b0f-1a2b3c4d5e6f";
const USERS = [USER, OTHER_USER];

/** The cipher id for test number `n`. */
export const cipherId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` as CipherId;

/** Long enough for all work that is not held, far below the recovery time. */
const SETTLE_MS = 100;
const DRIVE_STEP_MS = 1;
/** How long a decrypt, server write or API call takes when it is not held. */
const GATE_MS = 1;
const DRIVE_LIMIT_MS = 4000;
/** The background recovers first, then the popup. */
const EVENTUAL_MS = 2 * CLEARED_VIEWS_RECOVERY_MS + 1000;
const EVENTUAL_STEP_MS = 10;
const START = new Date("2026-01-01T00:00:00.000Z").getTime();

type ServerCipher = { id: CipherId; revision: number; folderId?: string; deleted?: boolean };
/** What a test sees of a cipher, as one comparable string. */
type Summary = string;

const summarize = (id: string, name: string, folderId?: string | null): Summary =>
  `${id}|${name}|${folderId ?? ""}`;
const nameOf = (revision: number) => `revision ${revision}`;
const dateOf = (revision: number) => new Date(START + revision * 1000).toISOString();

/** Lets callers through, or queues them while held. */
class GateQueue {
  private queue: ((outcome: Outcome) => void)[] | undefined;
  private failures = 0;

  async pass(): Promise<void> {
    if (this.failures > 0) {
      this.failures--;
      throw new Error("Failed by the test");
    }
    if (this.queue == null) {
      await new Promise((resolve) => setTimeout(resolve, GATE_MS));
      return;
    }
    const outcome = await new Promise<Outcome>((resolve) => this.queue!.push(resolve));
    if (outcome === Outcome.Fail) {
      throw new Error("Failed by the test");
    }
  }

  failNext(): void {
    this.failures++;
  }

  hold(): void {
    this.queue ??= [];
  }

  release(outcome: Outcome): void {
    const queued = this.queue ?? [];
    this.queue = undefined;
    queued.forEach((resume) => resume(outcome));
  }

  releaseNext(outcome: Outcome, index: number): void {
    this.queue?.splice(index, 1)[0]?.(outcome);
  }

  get pending(): number {
    return this.queue?.length ?? 0;
  }

  get isHeld(): boolean {
    return this.queue != null;
  }
}

/** The vault on the server, shared by all contexts. */
class FakeServer {
  private readonly vaults = new Map<UserId, Map<CipherId, ServerCipher>>();
  private revision = 0;
  syncRequests = 0;

  vault(userId: UserId): Map<CipherId, ServerCipher> {
    const vault = this.vaults.get(userId) ?? new Map<CipherId, ServerCipher>();
    this.vaults.set(userId, vault);
    return vault;
  }

  save(userId: UserId, id: CipherId, change: Partial<ServerCipher> = {}): ServerCipher {
    const saved = { ...this.vault(userId).get(id), ...change, id, revision: ++this.revision };
    this.vault(userId).set(id, saved);
    return saved;
  }

  response(cipher: ServerCipher): CipherResponse {
    return new CipherResponse({
      Id: cipher.id,
      FolderId: cipher.folderId,
      Type: CipherType.SecureNote,
      Name: nameOf(cipher.revision),
      SecureNote: { Type: 0 },
      Edit: true,
      RevisionDate: dateOf(cipher.revision),
      CreationDate: dateOf(0),
      DeletedDate: cipher.deleted ? dateOf(cipher.revision) : null,
      Reprompt: 0,
    });
  }

  syncResponse(userId: UserId): SyncResponse {
    return {
      profile: {
        id: userId,
        organizations: [],
        providers: [],
        providerOrganizations: [],
        creationDate: dateOf(0),
      },
      folders: [],
      collections: [],
      ciphers: [...this.vault(userId).values()].map((cipher) => this.response(cipher)),
      sends: [],
    } as unknown as SyncResponse;
  }
}

/** Views a context's subscribers got, for the active account. */
class ViewRecorder {
  readonly emitted: (Summary[] | null)[] = [];
  error: unknown;
  completed = false;

  watch(views$: Observable<(CipherView | CipherListView)[] | null>): void {
    views$.subscribe({
      next: (views) =>
        this.emitted.push(
          views?.map((v) => summarize(String(v.id), v.name, v.folderId as string)).sort() ?? null,
        ),
      error: (error: unknown) => (this.error = error),
      complete: () => (this.completed = true),
    });
  }

  /** Forgets what was emitted so far, except the latest views. */
  reset(): void {
    this.emitted.splice(0, this.emitted.length - 1);
  }

  get latest(): Summary[] | null | undefined {
    return this.emitted.at(-1);
  }
}

export type RaceContext<TSync> = {
  readonly context: Context;
  readonly cipherService: CipherService;
  readonly syncService: TSync;
  readonly accountService: AccountServiceImplementation;
  /** `cipherListViewsIncludingRestricted$`, which the vault list shows. */
  readonly list: ViewRecorder;
  /** `cipherViews$`, which the item view and autofill use. */
  readonly full: ViewRecorder;
  readonly keys: Map<UserId, BehaviorSubject<CipherDecryptionKeys | null>>;
};
export type BackgroundContext = RaceContext<DefaultSyncService>;
export type PopupContext = RaceContext<ForegroundSyncService>;

/**
 * The background and any number of popups, each with the cipher, sync, state and storage services
 * the extension builds, talking through a {@link FakeExtension}. Decryption, keys, the SDK's server
 * writes and the API are fakes that can be held.
 *
 *   popup                                        background
 *   ForegroundCipherService ── getCipherListViews ──▶ RuntimeBackground ──▶ CipherService
 *          ▲                                                                    │
 *          └──────────── cipherListViewsChanged ◀── ListViewsAnnouncerService ◀─┘
 *   ForegroundSyncService ───────── doFullSync ──▶ SyncServiceListener ──▶ DefaultSyncService
 *   ForegroundMemoryStorageService ──── port ────▶ session or memory storage
 */
export class CipherRaceHarness {
  readonly extension: FakeExtension;
  readonly server = new FakeServer();
  readonly popups: PopupContext[] = [];
  decrypts = 0;
  background!: BackgroundContext;

  private readonly unlocked = new Set<UserId>(USERS);
  private readonly sealed = new Map<string, { key: string; value: string }>();
  private readonly gates: Record<Gate, GateQueue> = {
    [Gate.Decrypt]: new GateQueue(),
    [Gate.ServerWrite]: new GateQueue(),
    [Gate.Api]: new GateQueue(),
  };
  private readonly heldChannels = new Set<Channel>();
  private activeUser = USER;

  private constructor(readonly backend: Backend) {
    this.extension = new FakeExtension(backend);
  }

  /** Starts the background with the test ciphers `stored` synced for the active account. */
  static async create(backend: Backend, stored: number[] = [1, 2]): Promise<CipherRaceHarness> {
    const harness = new CipherRaceHarness(backend);
    harness.extension.install();
    jest.setSystemTime(START);
    stored.forEach((n) => harness.server.save(USER, cipherId(n)));
    harness.server.save(OTHER_USER, cipherId(99));

    harness.background = harness.startBackground();
    await harness.inBackground(async ({ accountService }) => {
      for (const userId of USERS) {
        await accountService.addAccount(userId, mockAccountInfoWith());
      }
      await accountService.switchAccount(USER);
    });
    for (const userId of USERS) {
      await harness.inBackground(({ cipherService }) =>
        cipherService.replace(harness.serverData(userId), userId),
      );
    }
    await harness.settle();
    return harness;
  }

  dispose(): void {
    this.popups.forEach(({ context }) => this.extension.close(context));
    this.extension.close(this.background.context);
    this.extension.dispose();
  }

  // -- Contexts --

  async openPopup(): Promise<PopupContext> {
    const popup = this.startPopup();
    await this.settle();
    return popup;
  }

  startPopup(): PopupContext {
    const context = this.extension.open(ContextKind.Popup);
    const popup = this.extension.run(context, () => {
      const messageListener = new MessageListener(fromChromeRuntimeMessaging());
      const memory = new ForegroundMemoryStorageService();
      const shared =
        this.backend === Backend.Chrome
          ? { memory: new BrowserMemoryStorageService(), largeObjects: memory }
          : { memory, largeObjects: memory };
      const services = this.services(context, shared, (...args) =>
        Reflect.construct(ForegroundCipherService, [messageListener, ...args]),
      );
      const { cipherService, accountService, authService, stateProvider, apiService } = services;
      const syncService = new ForegroundSyncService(
        mock(),
        mock(),
        mock(),
        services.messageSender,
        services.logService,
        asAbstraction(cipherService),
        mock(),
        apiService,
        accountService,
        authService,
        mock(),
        mock(),
        messageListener,
        stateProvider,
        mock(),
        mock(),
      );
      return { ...services, syncService };
    });
    this.popups.push(popup);
    return popup;
  }

  closePopup(popup: PopupContext): void {
    this.extension.close(popup.context);
    this.popups.splice(this.popups.indexOf(popup), 1);
  }

  /**
   * Ends the service worker and starts a new one. Storage survives. MV3 only.
   *
   * `handlersAfterMs` delays the list view handler and announcer, which `MainBackground.bootstrap`
   * starts last: a popup that opens meanwhile gets no answer.
   */
  restartBackground(handlersAfterMs = 0): void {
    if (this.backend !== Backend.Chrome) {
      throw new Error("Only an MV3 service worker restarts");
    }
    this.extension.close(this.background.context);
    this.background = this.startBackground(handlersAfterMs);
  }

  /** Runs `action` in the background and waits for it. Times out while it waits on something held. */
  inBackground<T>(action: (background: BackgroundContext) => Promise<T>): Promise<T> {
    return this.drive(this.start(this.background, action));
  }

  /** Runs `action` in `popup` and waits for it. */
  inPopup<T>(popup: PopupContext, action: (popup: PopupContext) => Promise<T>): Promise<T> {
    return this.drive(this.start(popup, action));
  }

  /** Starts `action` without waiting. Pass the promise to {@link drive} to finish it. */
  start<TContext extends RaceContext<unknown>, T>(
    target: TContext,
    action: (target: TContext) => Promise<T>,
  ): Promise<T> {
    const started = this.extension.run(target.context, () => action(target));
    // The test looks at the outcome later, or not at all once the context is closed.
    started.catch(() => {});
    return started;
  }

  async drive<T>(work: Promise<T>): Promise<T> {
    let done = false;
    const finish = () => (done = true);
    work.then(finish, finish);
    for (let elapsed = 0; !done; elapsed += DRIVE_STEP_MS) {
      if (elapsed > DRIVE_LIMIT_MS) {
        throw new Error("The work did not finish; is something it needs held?");
      }
      await this.extension.advance(DRIVE_STEP_MS);
    }
    return await work;
  }

  // -- Time and order --

  hold(point: Channel | Gate): void {
    if (this.isGate(point)) {
      this.gates[point].hold();
      return;
    }
    this.heldChannels.add(point);
    this.extension.hold(point);
  }

  release(point: Channel | Gate, outcome: Outcome = Outcome.Succeed): void {
    if (this.isGate(point)) {
      this.gates[point].release(outcome);
      return;
    }
    this.heldChannels.delete(point);
    this.extension.release(point);
  }

  /** Lets one held delivery or call through and keeps holding. */
  releaseNext(point: Channel | Gate, index = 0, outcome: Outcome = Outcome.Succeed): void {
    if (this.isGate(point)) {
      this.gates[point].releaseNext(outcome, index);
      return;
    }
    this.extension.releaseNext(point, index);
  }

  releaseAll(): void {
    this.heldChannels.forEach((channel) => this.release(channel));
    Object.values(Gate).forEach((gate) => this.release(gate));
  }

  failNext(gate: Gate): void {
    this.gates[gate].failNext();
  }

  pending(point: Channel | Gate): number {
    return this.isGate(point) ? this.gates[point].pending : this.extension.pending(point);
  }

  /** Finishes all work that is not held, without reaching the recovery time. */
  async settle(): Promise<void> {
    await this.extension.advance(SETTLE_MS);
  }

  async advance(ms: number): Promise<void> {
    await this.extension.advance(ms);
  }

  // -- Accounts --

  isUnlocked(userId: UserId = this.activeUser): boolean {
    return this.unlocked.has(userId);
  }

  /** In the order of `LockService.wipeDecryptedState`: the cache goes first, then the keys. */
  startLock(userId: UserId = this.activeUser): Promise<void> {
    return this.start(this.background, async ({ cipherService }) => {
      await cipherService.clearCache(userId);
      this.unlocked.delete(userId);
      this.setKeys(userId, null);
    });
  }

  async lock(userId: UserId = this.activeUser): Promise<void> {
    await this.drive(this.startLock(userId));
  }

  unlock(userId: UserId = this.activeUser): void {
    if (!this.unlocked.has(userId)) {
      this.unlocked.add(userId);
      this.setKeys(userId, KEYS);
    }
  }

  startSwitch(userId: UserId): Promise<void> {
    this.activeUser = userId;
    return this.start(this.background, ({ accountService }) =>
      accountService.switchAccount(userId),
    );
  }

  async switchAccount(userId: UserId): Promise<void> {
    await this.drive(this.startSwitch(userId));
    await this.settle();
  }

  // -- Server --

  /** Changes a cipher on the server only, e.g. from another device. Returns its notification. */
  changeOnServer(n: number, userId: UserId = USER) {
    const { id, revision } = this.server.save(userId, cipherId(n));
    return this.notification(id, revision);
  }

  notification(id: CipherId, revision: number): SyncCipherNotification {
    return new SyncCipherNotification({
      Id: id,
      UserId: USER,
      OrganizationId: "",
      CollectionIds: [],
      RevisionDate: dateOf(revision),
    });
  }

  /** The server's copy of a cipher, as a sync or a notification stores it. */
  serverCipher(n: number, userId: UserId = USER): CipherData {
    return new CipherData(this.server.response(this.server.vault(userId).get(cipherId(n))!));
  }

  serverData(userId: UserId): Record<CipherId, CipherData> {
    return Object.fromEntries(
      [...this.server.vault(userId).values()].map((cipher) => [
        cipher.id,
        new CipherData(this.server.response(cipher)),
      ]),
    ) as Record<CipherId, CipherData>;
  }

  // -- Invariants --

  /** The ciphers on disk for `userId`. */
  async stored(userId: UserId = this.activeUser): Promise<Summary[]> {
    const key = ENCRYPTED_CIPHERS.buildKey(userId);
    const values = await this.drive(
      new Promise<Record<string, { value: string }>>((resolve) =>
        this.extension.chrome.storage.local.get(key, resolve),
      ),
    );
    const ciphers = JSON.parse(values[key]?.value ?? "{}") as Record<string, CipherData>;
    return Object.values(ciphers)
      .map((cipher) => summarize(cipher.id, cipher.name, cipher.folderId))
      .sort();
  }

  /**
   * Waits for the work in progress, then checks every open context:
   *
   * - no view stream ended
   * - unlocked: the views are the ciphers on disk, not `null`
   * - locked: the background has no views. A popup keeps its views until the process reload.
   */
  async expectConsistent(recovery: Recovery = Recovery.Prompt): Promise<void> {
    this.expectNothingHeld();
    if (recovery === Recovery.Eventual) {
      await this.extension.advance(EVENTUAL_MS, EVENTUAL_STEP_MS);
    }
    await this.settle();

    const { background, popups } = this;
    const views = Object.fromEntries(
      [background, ...popups].flatMap(({ context, list, full }) => [
        [`${context.kind} ${context.id} list`, list],
        [`${context.kind} ${context.id} full`, full],
      ]),
    );
    const pick = <T>(of: (recorder: ViewRecorder) => T) =>
      Object.fromEntries(Object.entries(views).map(([name, recorder]) => [name, of(recorder)]));

    expect(pick(({ error, completed }) => ({ error, completed }))).toEqual(
      pick(() => ({ error: undefined as unknown, completed: false })),
    );

    if (!this.isUnlocked()) {
      expect([background.list.latest ?? null, background.full.latest ?? null]).toEqual([
        null,
        null,
      ]);
      return;
    }
    const stored = await this.stored();
    expect(pick(({ latest }) => latest)).toEqual(pick(() => stored));
  }

  /** Checks that the ciphers on disk are the server's. */
  async expectSynced(userId: UserId = this.activeUser): Promise<void> {
    const onServer = [...this.server.vault(userId).values()].map((cipher) =>
      summarize(cipher.id, nameOf(cipher.revision), cipher.folderId),
    );
    expect(await this.stored(userId)).toEqual(onServer.sort());
  }

  private expectNothingHeld(): void {
    const held = [
      ...this.heldChannels,
      ...Object.values(Gate).filter((gate) => this.gates[gate].isHeld),
    ];
    if (held.length > 0) {
      throw new Error(`Release ${held.join(", ")} first`);
    }
  }

  // -- Services --

  private isGate(point: Channel | Gate): point is Gate {
    return Object.values<string>(Gate).includes(point);
  }

  private setKeys(userId: UserId, keys: CipherDecryptionKeys | null): void {
    for (const target of [this.background, ...this.popups]) {
      this.extension.run(target.context, () => target.keys.get(userId)!.next(keys));
    }
  }

  private startBackground(handlersAfterMs = 0): BackgroundContext {
    const context = this.extension.open(ContextKind.Background);
    return this.extension.run(context, () => {
      const messageListener = new MessageListener(fromChromeRuntimeMessaging());
      const services = this.services(context, this.backgroundMemory(), (...args) =>
        Reflect.construct(CipherService, args),
      );
      const { cipherService, accountService, logService, messageSender } = services;
      const syncService = this.syncService(services);

      new SyncServiceListener(syncService, messageListener, messageSender, logService)
        .listener$()
        .subscribe();

      const startHandlers = () => {
        void new RuntimeBackground(
          // A plain object: `mock()` walks its defaults deeply, and the service graph is cyclic.
          { cipherService } as unknown as ConstructorParameters<typeof RuntimeBackground>[0],
          mock(),
          mock(),
          mock(),
          mock(),
          mock(),
          logService,
          mock(),
          new MessageListener(of()),
          accountService,
          mock(),
          mock(),
          mock(),
          mock(),
          mock(),
          mock(),
          mock(),
          mock(),
        ).init();
        new ListViewsAnnouncerService(
          accountService,
          asAbstraction(cipherService),
          messageSender,
        ).init();
      };
      if (handlersAfterMs > 0) {
        setTimeout(startHandlers, handlersAfterMs);
      } else {
        startHandlers();
      }
      return { ...services, syncService };
    });
  }

  /** The storage classes `main.background.ts` picks per manifest version. */
  private backgroundMemory() {
    const logService = logs();
    if (this.backend === Backend.Firefox) {
      const memory = new BackgroundMemoryStorageService(logService);
      return { memory, largeObjects: memory };
    }
    const largeObjects = new LocalBackedSessionStorageService(
      new BrowserMemoryStorageService(),
      new BrowserLocalStorageService(logService),
      sessionKeys(),
      this.sessionEncryption(),
      mock(),
      logService,
    );
    return { memory: new BrowserMemoryStorageService(), largeObjects };
  }

  /** What both contexts build: state on browser storage and a cipher service on top. */
  private services(
    context: Context,
    storage: Record<"memory" | "largeObjects", AbstractStorageService & ObservableStorageService>,
    create: (...args: ConstructorParameters<typeof CipherService>) => CipherService,
  ) {
    const logService = logs();
    const disk = new BrowserLocalStorageService(logService);
    const provider = new BrowserStorageServiceProvider(
      disk,
      storage.memory,
      storage.largeObjects,
      disk,
    );
    const globalState = new DefaultGlobalStateProvider(provider, logService);
    const singleUserState = new DefaultSingleUserStateProvider(
      provider,
      new DefaultStateEventRegistrarService(globalState, provider),
      logService,
    );
    const accountService = new AccountServiceImplementation(globalState, singleUserState);
    const stateProvider = new DefaultStateProvider(
      new DefaultActiveUserStateProvider(
        new DefaultActiveUserAccessor(accountService),
        singleUserState,
      ),
      singleUserState,
      globalState,
      new InlineDerivedStateProvider(),
    );

    const keys = new Map(
      USERS.map((userId) => [userId, new BehaviorSubject(this.unlocked.has(userId) ? KEYS : null)]),
    );
    const keyService = mock<KeyService>();
    keyService.cipherDecryptionKeys$.mockImplementation((userId) => keys.get(userId)!);
    keyService.userKey$.mockImplementation((userId) =>
      keys.get(userId)!.pipe(map((value) => value?.userKey ?? null)),
    );
    const authService = mock<AuthService>();
    authService.authStatusFor$.mockImplementation((userId) =>
      keys
        .get(userId)!
        .pipe(
          map((value) =>
            value == null ? AuthenticationStatus.Locked : AuthenticationStatus.Unlocked,
          ),
        ),
    );

    const apiService = this.api(accountService);
    const cipherService = create(
      keyService,
      mock(),
      mock(),
      apiService,
      // Without a collator the service leaves the order alone.
      { collator: null } as unknown as ConstructorParameters<typeof CipherService>[4],
      mock(),
      mock(),
      mock(),
      mock(),
      stateProvider,
      accountService,
      logService,
      this.decryption(),
      this.sdk(stateProvider),
    );

    const list = new ViewRecorder();
    const full = new ViewRecorder();
    const forActive = <T>(views$: (userId: UserId) => Observable<T | null>) =>
      accountService.activeAccount$.pipe(
        map((account) => account?.id ?? null),
        distinctUntilChanged(),
        switchMap((userId) => (userId == null ? of(null) : views$(userId))),
      );
    list.watch(forActive((userId) => cipherService.cipherListViewsIncludingRestricted$(userId)));
    full.watch(forActive((userId) => cipherService.cipherViews$(userId)));

    return {
      context,
      cipherService,
      accountService,
      stateProvider,
      keyService,
      authService,
      apiService,
      logService,
      messageSender: new ChromeMessageSender(logService),
      keys,
      list,
      full,
    };
  }

  private syncService(services: ReturnType<CipherRaceHarness["services"]>): DefaultSyncService {
    const keyConnectorService = mock<KeyConnectorService>();
    keyConnectorService.convertAccountRequired$ = of(false);
    const userDecryptionOptionsService = {
      userDecryptionOptionsById$: () => of({ hasMasterPassword: true }),
    } as unknown as ConstructorParameters<typeof DefaultSyncService>[17];

    return new DefaultSyncService(
      mock(),
      services.accountService,
      services.apiService,
      mock(),
      mock(),
      asAbstraction(services.cipherService),
      services.keyService,
      mock(),
      services.messageSender,
      mock(),
      mock(),
      services.logService,
      keyConnectorService,
      mock(),
      mock(),
      mock(),
      mock(),
      userDecryptionOptionsService,
      mock(),
      async () => {},
      mock(),
      mock(),
      services.authService,
      services.stateProvider,
      mock(),
      sdkForSync(),
    );
  }

  private api(accountService: AccountServiceImplementation): ApiService {
    let activeUser: UserId = USER;
    accountService.activeAccount$.subscribe((account) => (activeUser = account?.id ?? activeUser));

    const api = mock<ApiService>();
    // The server answers with what it has when the request arrives.
    api.getSync.mockImplementation(async (userId) => {
      this.server.syncRequests++;
      const response = this.server.syncResponse(userId ?? activeUser);
      await this.gates[Gate.Api].pass();
      return response;
    });
    api.getFullCipherDetails.mockImplementation(async (id) => {
      const cipher = this.server.vault(activeUser).get(id as CipherId);
      await this.gates[Gate.Api].pass();
      if (cipher == null) {
        throw { statusCode: 404 };
      }
      return this.server.response(cipher);
    });
    return api;
  }

  private decryption(): CipherEncryptionService {
    // The SDK has no client for a locked account.
    const start = async (userId: UserId) => {
      if (!this.unlocked.has(userId)) {
        throw new Error("The account is locked");
      }
      this.decrypts++;
      await this.gates[Gate.Decrypt].pass();
    };
    const service = mock<CipherEncryptionService>();
    service.decryptManyWithFailures.mockImplementation(async (ciphers, userId) => {
      await start(userId);
      const views = ciphers.map((cipher) => ({
        id: cipher.id,
        name: cipher.name?.encryptedString,
        folderId: cipher.folderId,
        type: "secureNote",
      }));
      return [views as unknown as CipherListView[], []];
    });
    // `cipherViews$` decrypts one cipher at a time.
    service.decrypt.mockImplementation(async (cipher, userId) => {
      await start(userId);
      return decryptedView(cipher);
    });
    return service;
  }

  /**
   * The SDK's server writes. Like the SDK, a write updates the server first, then the calling
   * context's encrypted ciphers through a `RepositoryRecord`.
   */
  private sdk(stateProvider: StateProvider): CipherSdkService {
    const write = async (
      userId: UserId,
      change: () => ServerCipher[],
      removed: CipherId[] = [],
    ) => {
      await this.gates[Gate.ServerWrite].pass();
      const saved = change();
      removed.forEach((id) => this.server.vault(userId).delete(id));
      await stateProvider.getUser(userId, ENCRYPTED_CIPHERS).update((current) => {
        const next = { ...(current ?? {}) };
        saved.forEach((c) => (next[c.id] = toStored(new CipherData(this.server.response(c)))));
        removed.forEach((id) => delete next[id]);
        return next;
      });
    };
    const saveAll = (ids: string[], userId: UserId, change: Partial<ServerCipher>) =>
      write(userId, () => ids.map((id) => this.server.save(userId, id as CipherId, change)));
    const saveView = async (view: CipherView, userId: UserId) => {
      await saveAll([view.id], userId, { folderId: view.folderId });
      return view;
    };

    const service = mock<CipherSdkService>();
    service.createWithServer.mockImplementation((view, userId) => saveView(view, userId));
    service.updateWithServer.mockImplementation((view, userId) => saveView(view, userId));
    service.updateUserFieldsWithServer.mockImplementation((view, userId) => saveView(view, userId));
    service.deleteWithServer.mockImplementation((id, userId) =>
      write(userId, () => [], [id as CipherId]),
    );
    service.deleteManyWithServer.mockImplementation((ids, userId) =>
      write(userId, () => [], ids as CipherId[]),
    );
    service.softDeleteWithServer.mockImplementation((id, userId) =>
      saveAll([id], userId, { deleted: true }),
    );
    service.softDeleteManyWithServer.mockImplementation((ids, userId) =>
      saveAll(ids, userId, { deleted: true }),
    );
    service.restoreWithServer.mockImplementation((id, userId) =>
      saveAll([id], userId, { deleted: false }),
    );
    service.restoreManyWithServer.mockImplementation((ids, userId) =>
      saveAll(ids, userId, { deleted: false }),
    );
    // Moving to the folder an item is already in changes nothing, its revision date included.
    service.moveManyWithServer.mockImplementation((ids, folderId, userId) =>
      write(userId, () =>
        ids.map((id) => {
          const current = this.server.vault(userId).get(id as CipherId);
          return current?.folderId === folderId
            ? current
            : this.server.save(userId, id as CipherId, { folderId: folderId ?? undefined });
        }),
      ),
    );
    return service;
  }

  /** Encrypts to an opaque token. All service workers share it, like the key in session storage. */
  private sessionEncryption(): EncryptService {
    const service = mock<EncryptService>();
    const keyId = (key: SymmetricCryptoKey) => JSON.stringify(key.toJSON());

    service.encryptString.mockImplementation(async (value, key) => {
      const token = `2.${this.sealed.size}|${this.sealed.size}|${this.sealed.size}`;
      this.sealed.set(token, { key: keyId(key), value });
      return new EncString(token);
    });
    service.decryptString.mockImplementation(async (encString, key) => {
      const entry = this.sealed.get(encString.encryptedString!);
      if (entry == null || entry.key !== keyId(key)) {
        throw new Error("MAC comparison failed");
      }
      return entry.value;
    });
    return service;
  }
}

/** `CipherService` does not match its abstraction under strict type checks. */
const asAbstraction = (service: CipherService) => service as unknown as CipherServiceAbstraction;

const KEYS = { userKey: {}, orgKeys: {} } as CipherDecryptionKeys;

/** A `CipherData` as it comes back from storage. */
const toStored = (data: CipherData) => CipherData.fromJSON(JSON.parse(JSON.stringify(data)));

function decryptedView(cipher: Cipher): CipherView {
  const view = new CipherView(cipher);
  view.name = cipher.name!.encryptedString!;
  view.edit = true;
  return view;
}

function logs(): LogService {
  const logService = mock<LogService>();
  logService.startMeasurement.mockReturnValue(mock());
  return logService;
}

function sessionKeys(): KeyGenerationService {
  const service = mock<KeyGenerationService>();
  service.createKeyWithPurpose.mockResolvedValue({
    salt: "",
    material: {} as any,
    derivedKey: makeSymmetricCryptoKey(64),
  });
  return service;
}

/** The SDK calls a full sync makes besides storing ciphers. */
function sdkForSync(): SdkService {
  const client = {
    crypto_sync_handler: () => ({ on_sync: async () => {} }),
    sends: () => ({ retry_pending_deletions: async () => {} }),
  };
  const reference = { take: () => ({ value: client, [Symbol.dispose]: () => {} }) };
  return { userClient$: () => of(reference) } as unknown as SdkService;
}
