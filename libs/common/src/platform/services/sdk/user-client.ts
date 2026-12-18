import { BehaviorSubject, distinctUntilChanged, Observable } from "rxjs";

import {
  InitUserCryptoRequest,
  isUnlockError,
  PasswordManagerClient,
  UnsignedSharedKey,
} from "@bitwarden/sdk-internal";

import { OrganizationId, UserId } from "../../../types/guid";
import { LogService } from "../../abstractions/log.service";
import {
  asUuid,
  SdkClientUnavailableError,
  UserNotLoggedInError,
} from "../../abstractions/sdk/sdk.service";
import { Rc } from "../../misc/reference-counting/rc";

/**
 * The states of a logged-in user's long-lived client.
 *
 * - `creating`: the client is being created. If creation fails, `clientPromise` rejects and the
 *   state stays `creating` until the object is disposed.
 * - `locked`: the client holds no user key.
 * - `unlocked`: the client holds a user key, and organization keys are pending.
 * - `ready`: the client holds a user key and organization keys, so it can decrypt.
 * - `disposed`: the user logged out. The client is marked for disposal.
 */
export type UserClientState =
  | { kind: "creating"; clientPromise: Promise<Rc<PasswordManagerClient>> }
  | { kind: "locked"; client: Rc<PasswordManagerClient> }
  | { kind: "unlocked"; client: Rc<PasswordManagerClient> }
  | { kind: "ready"; client: Rc<PasswordManagerClient> }
  | { kind: "disposed" };

type ClientState = Extract<UserClientState, { client: Rc<PasswordManagerClient> }>;

/**
 * One logged-in user's long-lived SDK client and the state of its keys.
 *
 * Starts creating the client on construction. The client lives until {@link dispose}, and lock
 * and unlock change the keys it holds, never the instance.
 *
 * An operation that awaits the SDK applies its transition only if the state did not change in
 * the meantime. A lock or logout that lands during the call wins.
 */
export class UserClient {
  private state: UserClientState;
  private readonly readySubject = new BehaviorSubject(false);
  private readonly disposedSignal: Promise<void>;
  private signalDisposed!: () => void;

  /**
   * Whether the client can decrypt: true only in the `ready` state. Emits false and completes
   * on {@link dispose}.
   */
  readonly ready$: Observable<boolean> = this.readySubject.pipe(distinctUntilChanged());

  /**
   * @param userId The user the client belongs to, used for errors and logs
   * @param create Creates the user's client, holding no keys
   * @param logService Receives the failures that are not returned to a caller
   */
  constructor(
    private readonly userId: UserId,
    create: () => Promise<PasswordManagerClient>,
    private readonly logService: LogService,
  ) {
    this.disposedSignal = new Promise((resolve) => (this.signalDisposed = resolve));

    const message = `Failed to create the SDK client for user (${userId})`;
    const clientPromise = create().then(
      (client) => new Rc(client),
      (e: unknown) => {
        if (this.state === creating) {
          this.logService.error(message, e);
        }
        throw errorWithCause(message, e);
      },
    );
    const creating: UserClientState = { kind: "creating", clientPromise };
    this.state = creating;

    clientPromise.then(
      (client) => {
        if (this.state === creating) {
          this.setState({ kind: "locked", client });
        } else {
          // Disposed while creating: the client was never handed out, so it is freed at once.
          client.markForDisposal();
        }
      },
      // The creation error reaches callers through `client()` and was logged above.
      () => {},
    );
  }

  /** The current state, for tests and diagnostics. */
  get kind(): UserClientState["kind"] {
    return this.state.kind;
  }

  /**
   * Resolves with the client once it is created.
   *
   * The returned {@link Rc} is the one this object keeps for the life of the client, so taking a
   * reference and disposing it never frees the client.
   *
   * @throws The creation error if the client could not be created
   * @throws {UserNotLoggedInError} if the object is or becomes disposed first
   */
  async client(): Promise<Rc<PasswordManagerClient>> {
    const state = this.state;
    if (state.kind === "creating") {
      await Promise.race([state.clientPromise, this.disposedSignal]);
      return this.client();
    }
    if (state.kind === "disposed") {
      throw new UserNotLoggedInError(this.userId);
    }
    return state.client;
  }

  /**
   * Unlocks the user crypto of the client and returns the client. Waits for the client while it
   * is being created.
   *
   * The request always has to prove the user key. The SDK reports `AlreadyUnlocked` for a client
   * that holds a user key without reading the request, so a held key never makes the unlock
   * succeed. Instead, the client is locked and the request unlocks it from no keys, in every state
   * and for every unlock method. If the request is wrong, the client stays `locked`, also when it
   * was `unlocked` or `ready` before. A correct request on an `unlocked` or `ready` client moves it
   * to `unlocked`, so `ready$` emits false until the organization keys are applied again.
   *
   * A lock that lands while the held keys are cleared or while the request unlocks the client
   * wins: the unlock rejects and the client stays `locked` with no keys.
   *
   * @throws Any SDK error, for example for a wrong PIN or password. The client is then in the
   * state it was in, or `locked` if it held a user key.
   * @throws {SdkClientUnavailableError} with reason `locked` if a lock lands while a held key is
   * replaced
   */
  async unlock(request: InitUserCryptoRequest): Promise<Rc<PasswordManagerClient>> {
    const client = await this.client();
    this.throwIfDisposed();
    const from = this.state as ClientState;

    try {
      await sdkUnlock(client, request);
    } catch (e) {
      if (!(isUnlockError(e) && e.variant === "AlreadyUnlocked")) {
        throw e;
      }
      return await this.unlockFromNoKeys(client, from, request);
    }

    this.throwIfDisposed();
    if (this.state === from) {
      this.setState({ kind: "unlocked", client });
    }
    return client;
  }

  /**
   * Clears the keys that the client holds, then unlocks it with the request. A lock or logout that
   * lands in between wins.
   *
   * @param from The state the unlock started from
   */
  private async unlockFromNoKeys(
    client: Rc<PasswordManagerClient>,
    from: ClientState,
    request: InitUserCryptoRequest,
  ): Promise<Rc<PasswordManagerClient>> {
    this.throwIfDisposed();
    if (this.state !== from) {
      // A lock landed during the first SDK call and cleared the keys.
      throw new SdkClientUnavailableError(this.userId, "locked");
    }

    // `lockClient` sets the `locked` state before it awaits the SDK, so `cleared` is the state
    // this unlock set. Any other state later means that another lock landed.
    const clearing = this.lockClient(client);
    const cleared = this.state;
    await clearing;
    this.throwIfDisposed();
    if (this.state !== cleared) {
      throw new SdkClientUnavailableError(this.userId, "locked");
    }

    // A key that another unlock sets in the meantime makes this fail with `AlreadyUnlocked`
    // again, and the error is returned to the caller.
    await sdkUnlock(client, request);

    this.throwIfDisposed();
    if (this.state !== cleared) {
      // The lock's SDK call can clear the store before this unlock sets the key, so the key is
      // cleared again.
      await this.lockClient(client);
      throw new SdkClientUnavailableError(this.userId, "locked");
    }
    this.setState({ kind: "unlocked", client });
    return client;
  }

  /**
   * Applies organization keys and makes an `unlocked` client `ready`. On a `ready` client it
   * replaces the organization keys.
   *
   * Rejects on a `locked` client without calling the SDK. A locked client has no user key to
   * complete, and the SDK would accept an empty set of keys without one, which must not count as
   * ready. An unlock that a lock overtakes therefore fails here. A client that is being created
   * holds no user key either, and rejects the same way.
   *
   * Fails closed: if the keys cannot be applied to an `unlocked` client, the client is locked, so
   * the unlock ends in a lock instead of an unlocked user whose client never becomes ready. A
   * failure on a `ready` client is rethrown, and the client stays in the `ready` state.
   *
   * @throws {SdkClientUnavailableError} with reason `locked` if the client is locked or being
   * created, and `missing` after disposal
   * @throws The SDK error when the keys cannot be applied
   */
  async setOrgKeys(orgKeys: Record<OrganizationId, UnsignedSharedKey>): Promise<void> {
    const from = this.state;
    if (from.kind === "creating" || from.kind === "locked") {
      throw new SdkClientUnavailableError(this.userId, "locked");
    }
    if (from.kind === "disposed") {
      throw new SdkClientUnavailableError(this.userId, "missing");
    }

    try {
      using ref = from.client.take();
      await ref.value.crypto().initialize_org_crypto({
        organizationKeys: new Map(Object.entries(orgKeys).map(([k, v]) => [asUuid(k), v])),
      });
    } catch (e) {
      if (from.kind === "unlocked" && this.state === from) {
        await this.lockClient(from.client, e);
      }
      throw e;
    }

    if (this.state === from) {
      this.setState({ kind: "ready", client: from.client });
    }
  }

  /**
   * Clears the keys of the client. The instance is kept, so a later {@link unlock} unlocks the
   * same client. Does nothing while the client is being created or after disposal.
   *
   * Never rejects: the lock service wipes the rest of the user's decrypted state after this
   * resolves, and a rejection would leave the vault unlocked. Failures are logged.
   */
  async lock(): Promise<void> {
    const from = this.state;
    if (from.kind === "creating" || from.kind === "disposed") {
      return;
    }
    await this.lockClient(from.client);
  }

  /**
   * Loads feature flags into the client. While the client is being created, waits for it and then
   * loads the flags, because the new client may have read the flags before these were stored.
   *
   * @throws {SdkClientUnavailableError} with reason `missing` after disposal, or if the client
   * could not be created
   */
  async setFlags(flags: Map<string, boolean>): Promise<void> {
    if (this.state.kind === "creating") {
      try {
        await this.client();
      } catch (e) {
        throw new SdkClientUnavailableError(
          this.userId,
          "missing",
          e instanceof UserNotLoggedInError ? undefined : e,
        );
      }
    }

    const state = this.state;
    if (state.kind === "creating" || state.kind === "disposed") {
      throw new SdkClientUnavailableError(this.userId, "missing");
    }
    using ref = state.client.take();
    await ref.value.platform().load_flags(flags);
  }

  /**
   * Ends the object: the client is marked for disposal and freed once the last reference is
   * released, `ready$` emits false and completes, and every later call fails or does nothing. A
   * client that finishes creating afterwards is freed without being used.
   */
  dispose(): void {
    const from = this.state;
    if (from.kind === "disposed") {
      return;
    }

    this.setState({ kind: "disposed" });
    this.readySubject.complete();
    this.signalDisposed();
    if (from.kind !== "creating") {
      from.client.markForDisposal();
    }
  }

  /**
   * Moves to `locked` and clears the keys of the client, logging a failure.
   *
   * @param cause The error that made this lock necessary, logged with a lock failure
   */
  private async lockClient(client: Rc<PasswordManagerClient>, cause?: unknown): Promise<void> {
    this.setState({ kind: "locked", client });
    try {
      using ref = client.take();
      await ref.value.unlock().lock();
    } catch (e) {
      if (cause === undefined) {
        this.logService.error(`Failed to lock the SDK client for user (${this.userId})`, e);
      } else {
        this.logService.error(
          `Failed to lock the SDK client for user (${this.userId}) after another operation failed`,
          e,
          cause,
        );
      }
    }
  }

  private throwIfDisposed(): void {
    if (this.state.kind === "disposed") {
      throw new UserNotLoggedInError(this.userId);
    }
  }

  private setState(state: UserClientState): void {
    this.state = state;
    this.readySubject.next(state.kind === "ready");
  }
}

/** Unlocks the user crypto of the client with the request. */
async function sdkUnlock(
  client: Rc<PasswordManagerClient>,
  request: InitUserCryptoRequest,
): Promise<void> {
  using ref = client.take();
  await ref.value.unlock().unlock({ legacy: request });
}

/**
 * Creates an error that names what failed and keeps the original error as its `cause`. `cause` is
 * set by hand because the TS lib target predates the Error `cause` constructor option.
 */
export function errorWithCause(message: string, cause: unknown): Error & { cause: unknown } {
  const error = new Error(message) as Error & { cause: unknown };
  error.cause = cause;
  return error;
}
