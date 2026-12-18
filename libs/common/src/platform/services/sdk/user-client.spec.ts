import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom } from "rxjs";

import {
  CryptoClient,
  InitUserCryptoRequest,
  PasswordManagerClient,
  UnlockClient,
  UnlockError,
  UnsignedSharedKey,
} from "@bitwarden/sdk-internal";

import { ObservableTracker } from "../../../../spec";
import { OrganizationId, UserId } from "../../../types/guid";
import { LogService } from "../../abstractions/log.service";
import {
  SdkClientUnavailableError,
  UserNotLoggedInError,
} from "../../abstractions/sdk/sdk.service";
import { Utils } from "../../misc/utils";

import { UserClient } from "./user-client";

// The real guard needs the WASM module, so this mirrors it: the SDK's UnlockError is an Error
// named "UnlockError".
jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isUnlockError: (e: unknown) => e instanceof Error && e.name === "UnlockError",
}));

describe("UserClient", () => {
  const userId = "0da62ebd-98bb-4f42-a846-64e8555087d7" as UserId;
  const request = mock<InitUserCryptoRequest>();
  const orgKeys = { [Utils.newGuid() as OrganizationId]: "2.org-key" as UnsignedSharedKey };

  let logService!: MockProxy<LogService>;
  let client!: MockProxy<PasswordManagerClient>;
  let crypto!: MockProxy<CryptoClient>;
  let unlockClient!: MockProxy<UnlockClient>;
  let loadFlags!: jest.Mock;
  /** Whether the mocked SDK client holds a user key. */
  let holdsUserKey = false;

  beforeEach(() => {
    logService = mock<LogService>();
    client = mock<PasswordManagerClient>();
    crypto = mock<CryptoClient>();
    client.crypto.mockReturnValue(crypto);
    loadFlags = jest.fn();
    client.platform.mockReturnValue({ load_flags: loadFlags } as any);
    // Behaves like the SDK: unlocking a client that holds a user key fails with `AlreadyUnlocked`
    // and leaves the key alone, and locking clears the key.
    holdsUserKey = false;
    unlockClient = mock<UnlockClient>();
    unlockClient.unlock.mockImplementation(async () => {
      if (holdsUserKey) {
        throw unlockError("AlreadyUnlocked");
      }
      holdsUserKey = true;
    });
    unlockClient.lock.mockImplementation(async () => {
      holdsUserKey = false;
    });
    client.unlock.mockReturnValue(unlockClient);
  });

  function createUserClient(
    create: () => Promise<PasswordManagerClient> = () => Promise.resolve(client),
  ): UserClient {
    return new UserClient(userId, create, logService);
  }

  async function createLocked(): Promise<UserClient> {
    const user = createUserClient();
    await user.client();
    return user;
  }

  async function createReady(): Promise<UserClient> {
    const user = await createLocked();
    await user.unlock(request);
    await user.setOrgKeys({});
    return user;
  }

  /** A creation that only finishes when the test resolves or rejects it. */
  function pendingCreation() {
    let resolve!: (client: PasswordManagerClient) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<PasswordManagerClient>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { create: () => promise, resolve, reject };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  describe("creating", () => {
    it("starts creating the client on construction, and moves to locked once created", async () => {
      const creation = pendingCreation();
      const user = createUserClient(creation.create);

      expect(user.kind).toBe("creating");
      creation.resolve(client);
      await settle();

      expect(user.kind).toBe("locked");
    });

    it("is not ready", async () => {
      const user = createUserClient(pendingCreation().create);

      const tracker = new ObservableTracker(user.ready$);

      expect(tracker.emissions).toEqual([false]);
    });

    it("waits for the client in unlock, then unlocks it", async () => {
      const creation = pendingCreation();
      const user = createUserClient(creation.create);

      const unlock = user.unlock(request);
      await settle();
      expect(unlockClient.unlock).not.toHaveBeenCalled();
      creation.resolve(client);

      const rc = await unlock;
      using ref = rc.take();
      expect(ref.value).toBe(client);
      expect(user.kind).toBe("unlocked");
    });

    it("does nothing on lock", async () => {
      const user = createUserClient(pendingCreation().create);

      await user.lock();

      expect(user.kind).toBe("creating");
      expect(client.unlock).not.toHaveBeenCalled();
    });

    it("rejects setOrgKeys as locked without calling the SDK", async () => {
      const user = createUserClient(pendingCreation().create);

      await expect(user.setOrgKeys({})).rejects.toMatchObject(unavailable("locked"));

      expect(user.kind).toBe("creating");
      expect(client.crypto).not.toHaveBeenCalled();
    });

    it("waits for the client in setFlags, then loads the flags", async () => {
      const creation = pendingCreation();
      const user = createUserClient(creation.create);
      const flags = new Map([["flag", true]]);

      const setFlags = user.setFlags(flags);
      await settle();
      expect(loadFlags).not.toHaveBeenCalled();
      creation.resolve(client);
      await setFlags;

      expect(loadFlags).toHaveBeenCalledTimes(1);
      expect(loadFlags).toHaveBeenCalledWith(flags);
      expect(user.kind).toBe("locked");
    });

    it("rejects setFlags as missing, with the creation error as cause, when creation fails", async () => {
      const creation = pendingCreation();
      const user = createUserClient(creation.create);
      const creationError = new Error("creation failed");

      const setFlags = user.setFlags(new Map());
      creation.reject(creationError);

      const error = await setFlags.catch((e: unknown) => e);
      expect(error).toMatchObject(unavailable("missing"));
      expect((error as SdkClientUnavailableError).cause).toMatchObject({ cause: creationError });
      expect(loadFlags).not.toHaveBeenCalled();
    });

    it("rejects setFlags as missing when disposed while waiting for the client", async () => {
      const creation = pendingCreation();
      const user = createUserClient(creation.create);

      const setFlags = user.setFlags(new Map());
      user.dispose();

      await expect(setFlags).rejects.toMatchObject(unavailable("missing"));
      creation.resolve(client);
      await settle();
      expect(loadFlags).not.toHaveBeenCalled();
    });

    describe("given creation fails", () => {
      const creationError = new Error("creation failed");

      it("rejects unlock with an error that names the creation and keeps its cause", async () => {
        const user = createUserClient(() => Promise.reject(creationError));

        await expect(user.unlock(request)).rejects.toMatchObject({
          message: `Failed to create the SDK client for user (${userId})`,
          cause: creationError,
        });
        expect(user.kind).toBe("creating");
      });

      it("logs the failure", async () => {
        createUserClient(() => Promise.reject(creationError));
        await settle();

        expect(logService.error).toHaveBeenCalledWith(
          `Failed to create the SDK client for user (${userId})`,
          creationError,
        );
      });

      it("does not log when the object was disposed first", async () => {
        const creation = pendingCreation();
        const user = createUserClient(creation.create);

        user.dispose();
        creation.reject(creationError);
        await settle();

        expect(logService.error).not.toHaveBeenCalled();
      });
    });
  });

  describe("unlock", () => {
    it("moves a locked client to unlocked with the request, and returns the client", async () => {
      const user = await createLocked();

      const rc = await user.unlock(request);

      expect(rc).toBe(await user.client());
      expect(unlockClient.unlock).toHaveBeenCalledWith({ legacy: request });
      expect(user.kind).toBe("unlocked");
    });

    it("is not ready until organization keys are applied", async () => {
      const user = await createLocked();
      const tracker = new ObservableTracker(user.ready$);

      await user.unlock(request);

      expect(tracker.emissions).toEqual([false]);
    });

    describe("given the client already holds a user key", () => {
      const decryptedKeyRequest = (key: string): InitUserCryptoRequest =>
        ({ method: { decryptedKey: { decrypted_user_key: key } } }) as InitUserCryptoRequest;

      it("locks a ready client and unlocks it again with the request", async () => {
        const user = await createReady();
        unlockClient.unlock.mockClear();
        const tracker = new ObservableTracker(user.ready$);

        await expect(user.unlock(request)).resolves.toBe(await user.client());

        expect(unlockClient.lock).toHaveBeenCalledTimes(1);
        expect(unlockClient.unlock).toHaveBeenCalledTimes(2);
        expect(unlockClient.unlock).toHaveBeenLastCalledWith({ legacy: request });
        expect(user.kind).toBe("unlocked");
        expect(tracker.emissions).toEqual([true, false]);
      });

      it("locks an unlocked client and unlocks it again with the request", async () => {
        const user = await createLocked();
        await user.unlock(request);

        await user.unlock(request);

        expect(unlockClient.lock).toHaveBeenCalledTimes(1);
        expect(user.kind).toBe("unlocked");
      });

      it("checks the request on a locked client that holds a user key", async () => {
        const user = await createLocked();
        unlockClient.unlock.mockRejectedValueOnce(unlockError("AlreadyUnlocked"));

        await user.unlock(request);

        expect(unlockClient.lock).toHaveBeenCalledTimes(1);
        expect(unlockClient.unlock).toHaveBeenCalledTimes(2);
        expect(user.kind).toBe("unlocked");
      });

      it.each(["locked", "unlocked", "ready"] as const)(
        "rejects a wrong request on a %s client and leaves it locked",
        async (kind) => {
          const user = await createLocked();
          if (kind !== "locked") {
            await user.unlock(request);
          }
          if (kind === "ready") {
            await user.setOrgKeys({});
          }
          const error = unlockError("EncryptionSettings");
          unlockClient.unlock
            .mockRejectedValueOnce(unlockError("AlreadyUnlocked"))
            .mockRejectedValueOnce(error);

          await expect(user.unlock(request)).rejects.toBe(error);

          expect(unlockClient.lock).toHaveBeenCalledTimes(1);
          expect(user.kind).toBe("locked");
          await expect(firstValueFrom(user.ready$)).resolves.toBe(false);
        },
      );

      it("rejects with AlreadyUnlocked when another unlock sets a key after the lock", async () => {
        const user = await createReady();
        const error = unlockError("AlreadyUnlocked");
        unlockClient.unlock.mockRejectedValueOnce(error).mockRejectedValueOnce(error);

        await expect(user.unlock(request)).rejects.toBe(error);

        expect(user.kind).toBe("locked");
      });

      it("rejects with UserNotLoggedInError when disposed while the held key is cleared", async () => {
        const user = await createReady();
        let finishLock!: () => void;
        unlockClient.lock.mockReturnValueOnce(new Promise((resolve) => (finishLock = resolve)));

        const unlock = user.unlock(request);
        await settle();
        expect(unlockClient.lock).toHaveBeenCalled();
        user.dispose();
        finishLock();

        await expect(unlock).rejects.toThrow(UserNotLoggedInError);
        expect(user.kind).toBe("disposed");
      });

      it("locks a ready client and unlocks it again with a decrypted key, without reading the held key", async () => {
        const user = await createReady();
        const tracker = new ObservableTracker(user.ready$);
        const keyRequest = decryptedKeyRequest("user-key-b64");

        await user.unlock(keyRequest);
        await user.setOrgKeys({});

        expect(crypto.get_user_encryption_key).not.toHaveBeenCalled();
        expect(unlockClient.lock).toHaveBeenCalledTimes(1);
        expect(unlockClient.unlock).toHaveBeenLastCalledWith({ legacy: keyRequest });
        expect(user.kind).toBe("ready");
        expect(tracker.emissions).toEqual([true, false, true]);
      });

      it("rejects and stays locked with no key when a lock lands during the first SDK call", async () => {
        const user = await createReady();
        unlockClient.unlock.mockClear();
        let finishFirstCall!: () => void;
        unlockClient.unlock.mockImplementationOnce(async () => {
          await new Promise<void>((resolve) => (finishFirstCall = resolve));
          throw unlockError("AlreadyUnlocked");
        });

        const unlock = user.unlock(request);
        await settle();
        await user.lock();
        finishFirstCall();

        await expect(unlock).rejects.toThrow(SdkClientUnavailableError);
        expect(unlockClient.unlock).toHaveBeenCalledTimes(1);
        expect(user.kind).toBe("locked");
        expect(holdsUserKey).toBe(false);
      });

      it("rejects and stays locked with no key when a lock lands during the retry", async () => {
        const user = await createReady();
        unlockClient.unlock.mockClear();
        let finishRetry!: () => void;
        unlockClient.unlock
          .mockImplementationOnce(async () => {
            throw unlockError("AlreadyUnlocked");
          })
          .mockImplementationOnce(async () => {
            await new Promise<void>((resolve) => (finishRetry = resolve));
            // The SDK sets the key after the lock cleared the store.
            holdsUserKey = true;
          });

        const unlock = user.unlock(request);
        await settle();
        expect(unlockClient.unlock).toHaveBeenCalledTimes(2);
        await user.lock();
        finishRetry();

        await expect(unlock).rejects.toThrow(SdkClientUnavailableError);
        expect(user.kind).toBe("locked");
        expect(holdsUserKey).toBe(false);
      });

      it("rejects and stays locked when a lock lands while the held keys are cleared", async () => {
        const user = await createReady();
        unlockClient.unlock.mockClear();
        let finishClear!: () => void;
        unlockClient.lock.mockImplementationOnce(async () => {
          await new Promise<void>((resolve) => (finishClear = resolve));
          holdsUserKey = false;
        });

        const unlock = user.unlock(request);
        await settle();
        await user.lock();
        finishClear();

        await expect(unlock).rejects.toThrow(SdkClientUnavailableError);
        expect(unlockClient.unlock).toHaveBeenCalledTimes(1);
        expect(user.kind).toBe("locked");
        expect(holdsUserKey).toBe(false);
      });

      it("rejects a decrypted key that the SDK does not accept, and leaves the client locked", async () => {
        const user = await createReady();
        const error = unlockError("EncryptionSettings");
        unlockClient.unlock
          .mockRejectedValueOnce(unlockError("AlreadyUnlocked"))
          .mockRejectedValueOnce(error);

        await expect(user.unlock(decryptedKeyRequest("other-user-key-b64"))).rejects.toBe(error);

        expect(unlockClient.lock).toHaveBeenCalledTimes(1);
        expect(user.kind).toBe("locked");
      });
    });

    it("moves a ready client to unlocked when the SDK sets a fresh user key", async () => {
      const user = await createReady();
      unlockClient.unlock.mockResolvedValueOnce(undefined);
      const tracker = new ObservableTracker(user.ready$);

      await user.unlock(request);

      expect(user.kind).toBe("unlocked");
      expect(tracker.emissions).toEqual([true, false]);
    });

    it("rejects with any other SDK error and stays locked", async () => {
      const user = await createLocked();
      const error = unlockError("EncryptionSettings");
      unlockClient.unlock.mockRejectedValueOnce(error);

      await expect(user.unlock(request)).rejects.toBe(error);

      expect(user.kind).toBe("locked");
    });

    it("never locks the client", async () => {
      const user = await createLocked();

      await user.unlock(request);

      expect(unlockClient.lock).not.toHaveBeenCalled();
    });

    it("leaves the client locked when a lock lands during the unlock", async () => {
      const user = await createLocked();
      let finishUnlock!: () => void;
      unlockClient.unlock.mockReturnValueOnce(new Promise((resolve) => (finishUnlock = resolve)));

      const unlock = user.unlock(request);
      await settle();
      expect(unlockClient.unlock).toHaveBeenCalled();
      await user.lock();
      finishUnlock();
      await unlock;

      expect(user.kind).toBe("locked");
    });

    it("rejects with UserNotLoggedInError when disposed while the client is being created", async () => {
      const user = createUserClient(pendingCreation().create);

      const unlock = user.unlock(request);
      user.dispose();

      await expect(unlock).rejects.toThrow(UserNotLoggedInError);
    });

    it("rejects with UserNotLoggedInError when disposed during the unlock", async () => {
      const user = await createLocked();
      let finishUnlock!: () => void;
      unlockClient.unlock.mockReturnValueOnce(new Promise((resolve) => (finishUnlock = resolve)));

      const unlock = user.unlock(request);
      user.dispose();
      finishUnlock();

      await expect(unlock).rejects.toThrow(UserNotLoggedInError);
      expect(user.kind).toBe("disposed");
    });
  });

  describe("setOrgKeys", () => {
    it.each([
      ["no organization keys", {}],
      ["organization keys", orgKeys],
    ])("moves an unlocked client to ready with %s", async (_, keys) => {
      const user = await createLocked();
      await user.unlock(request);

      await user.setOrgKeys(keys);

      expect(user.kind).toBe("ready");
      await expect(firstValueFrom(user.ready$)).resolves.toBe(true);
      const [orgId, key] = Object.entries(keys)[0] ?? [];
      expect(crypto.initialize_org_crypto).toHaveBeenCalledWith({
        organizationKeys: new Map(orgId == null ? [] : [[orgId, key]]),
      });
    });

    it("replaces the keys of a ready client without leaving ready", async () => {
      const user = await createReady();
      const tracker = new ObservableTracker(user.ready$);

      await user.setOrgKeys(orgKeys);

      expect(crypto.initialize_org_crypto).toHaveBeenCalledTimes(2);
      expect(tracker.emissions).toEqual([true]);
    });

    it("rejects as locked on a locked client, even with no organization keys", async () => {
      const user = await createLocked();
      const tracker = new ObservableTracker(user.ready$);

      await expect(user.setOrgKeys({})).rejects.toMatchObject(unavailable("locked"));

      expect(user.kind).toBe("locked");
      expect(crypto.initialize_org_crypto).not.toHaveBeenCalled();
      expect(tracker.emissions).toEqual([false]);
    });

    it("leaves the client locked and not ready when a lock lands between unlock and setOrgKeys", async () => {
      const user = await createLocked();
      await user.unlock(request);
      await user.lock();

      await expect(user.setOrgKeys({})).rejects.toMatchObject(unavailable("locked"));

      expect(user.kind).toBe("locked");
      await expect(firstValueFrom(user.ready$)).resolves.toBe(false);
    });

    it("leaves the client locked when a lock lands while the keys are applied", async () => {
      const user = await createLocked();
      await user.unlock(request);
      let finishOrgKeys!: () => void;
      crypto.initialize_org_crypto.mockReturnValueOnce(
        new Promise((resolve) => (finishOrgKeys = resolve)),
      );

      const setOrgKeys = user.setOrgKeys({});
      await user.lock();
      finishOrgKeys();
      await setOrgKeys;

      expect(user.kind).toBe("locked");
    });

    describe("given applying the keys fails", () => {
      const orgKeysError = new Error("org keys failed");

      it("locks an unlocked client and rejects with the SDK error", async () => {
        const user = await createLocked();
        await user.unlock(request);
        crypto.initialize_org_crypto.mockRejectedValue(orgKeysError);

        await expect(user.setOrgKeys({})).rejects.toBe(orgKeysError);

        expect(unlockClient.lock).toHaveBeenCalledTimes(1);
        expect(user.kind).toBe("locked");
      });

      it("logs the lock failure with the original error when locking also fails", async () => {
        const user = await createLocked();
        await user.unlock(request);
        crypto.initialize_org_crypto.mockRejectedValue(orgKeysError);
        const lockError = new Error("lock failed");
        unlockClient.lock.mockRejectedValue(lockError);

        await expect(user.setOrgKeys({})).rejects.toBe(orgKeysError);

        expect(logService.error).toHaveBeenCalledWith(
          expect.stringContaining("Failed to lock the SDK client"),
          lockError,
          orgKeysError,
        );
        expect(user.kind).toBe("locked");
      });

      it("leaves a ready client ready and rejects", async () => {
        const user = await createReady();
        unlockClient.lock.mockClear();
        crypto.initialize_org_crypto.mockRejectedValue(orgKeysError);

        await expect(user.setOrgKeys({})).rejects.toBe(orgKeysError);

        expect(unlockClient.lock).not.toHaveBeenCalled();
        expect(user.kind).toBe("ready");
      });
    });
  });

  describe("lock", () => {
    it.each([
      ["locked", createLocked],
      [
        "unlocked",
        async () => {
          const user = await createLocked();
          await user.unlock(request);
          return user;
        },
      ],
      ["ready", createReady],
    ])("moves a %s client to locked and clears its keys", async (_, start) => {
      const user = await start();
      unlockClient.lock.mockClear();

      await user.lock();

      expect(user.kind).toBe("locked");
      expect(unlockClient.lock).toHaveBeenCalledTimes(1);
      await expect(firstValueFrom(user.ready$)).resolves.toBe(false);
    });

    it("keeps the same client instance, which unlocks again", async () => {
      const user = await createReady();
      const before = await user.client();

      await user.lock();

      await expect(user.unlock(request)).resolves.toBe(before);
      expect(user.kind).toBe("unlocked");
    });

    it("resolves, moves to locked and logs when the SDK fails to clear the keys", async () => {
      const user = await createReady();
      const lockError = new Error("lock failed");
      unlockClient.lock.mockRejectedValue(lockError);

      await expect(user.lock()).resolves.toBeUndefined();

      expect(user.kind).toBe("locked");
      expect(logService.error).toHaveBeenCalledWith(
        `Failed to lock the SDK client for user (${userId})`,
        lockError,
      );
    });
  });

  describe("setFlags", () => {
    it.each([
      ["locked", createLocked],
      [
        "unlocked",
        async () => {
          const user = await createLocked();
          await user.unlock(request);
          return user;
        },
      ],
      ["ready", createReady],
    ])("loads the flags into a %s client", async (_, start) => {
      const user = await start();
      const flags = new Map([["flag", true]]);

      await user.setFlags(flags);

      expect(loadFlags).toHaveBeenCalledWith(flags);
    });
  });

  describe("dispose", () => {
    it("marks the client for disposal, emits not ready and completes ready$", async () => {
      const user = await createReady();
      const rc = await user.client();
      const tracker = new ObservableTracker(user.ready$);
      const complete = jest.fn();
      user.ready$.subscribe({ complete });

      user.dispose();

      expect(user.kind).toBe("disposed");
      expect(rc.isMarkedForDisposal).toBe(true);
      expect(client.free).toHaveBeenCalledTimes(1);
      expect(tracker.emissions).toEqual([true, false]);
      expect(complete).toHaveBeenCalled();
    });

    it("frees the client only once the last reference is released", async () => {
      const user = await createLocked();
      const rc = await user.client();

      {
        using ref = rc.take();
        user.dispose();
        expect(ref.value).toBe(client);
        expect(client.free).not.toHaveBeenCalled();
      }

      expect(client.free).toHaveBeenCalledTimes(1);
    });

    it("frees a client that finishes creating afterwards, without using it", async () => {
      const creation = pendingCreation();
      const user = createUserClient(creation.create);

      user.dispose();
      creation.resolve(client);
      await settle();

      expect(client.free).toHaveBeenCalledTimes(1);
      expect(user.kind).toBe("disposed");
    });

    it("makes client() and unlock reject with UserNotLoggedInError, the pushes reject as missing and lock do nothing", async () => {
      const user = await createReady();
      unlockClient.lock.mockClear();
      crypto.initialize_org_crypto.mockClear();

      user.dispose();

      await expect(user.client()).rejects.toThrow(UserNotLoggedInError);
      await expect(user.unlock(request)).rejects.toThrow(UserNotLoggedInError);
      await user.lock();
      await expect(user.setOrgKeys({})).rejects.toMatchObject(unavailable("missing"));
      await expect(user.setFlags(new Map())).rejects.toMatchObject(unavailable("missing"));
      expect(unlockClient.lock).not.toHaveBeenCalled();
      expect(crypto.initialize_org_crypto).not.toHaveBeenCalled();
      expect(loadFlags).not.toHaveBeenCalled();
      expect(user.kind).toBe("disposed");
    });
  });
});

/** Matches a {@link SdkClientUnavailableError} for the test user with the given reason. */
function unavailable(reason: SdkClientUnavailableError["reason"]) {
  return expect.objectContaining({
    constructor: SdkClientUnavailableError,
    userId: "0da62ebd-98bb-4f42-a846-64e8555087d7",
    reason,
  });
}

function unlockError(variant: UnlockError["variant"]): UnlockError {
  return Object.assign(new Error(variant), { name: "UnlockError" as const, variant });
}
