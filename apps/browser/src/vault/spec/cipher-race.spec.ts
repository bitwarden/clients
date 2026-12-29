import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CLEARED_VIEWS_RECOVERY_MS } from "@bitwarden/common/vault/services/cipher.service";

import { Backend, Channel } from "../../../spec/fake-extension.spec-util";
import { BrowserApi } from "../../platform/browser/browser-api";
import { GET_CIPHER_LIST_VIEWS } from "../services/foreground-cipher.service";

import {
  BackgroundContext,
  cipherId,
  CipherRaceHarness,
  FOLDER,
  Gate,
  OTHER_USER,
  Outcome,
  PopupContext,
  Recovery,
  USER,
} from "./cipher-race.harness";

const BACKENDS = Object.values(Backend);
/** Delays that cover the whole duration of a sync or a save, one storage or message step each. */
const OFFSETS_MS = Array.from({ length: 25 }, (_, ms) => ms);

const HANDLERS_AFTER_MS = 500;

const viewOf = (n: number, folderId: string | null = null) =>
  Object.assign(new CipherView(), { id: cipherId(n), name: "edited", edit: true, folderId });

type Writer = BackgroundContext | PopupContext;

/** One call per method that writes to the server and clears the views first. */
const SERVER_WRITES: [string, (target: Writer) => Promise<unknown>][] = [
  ["createWithServer", ({ cipherService: c }) => c.createWithServer(viewOf(3), USER)],
  ["updateWithServer", ({ cipherService: c }) => c.updateWithServer(viewOf(1), USER)],
  [
    "moveManyWithServer",
    ({ cipherService: c }) => c.moveManyWithServer([cipherId(1)], FOLDER, USER),
  ],
  ["deleteWithServer", ({ cipherService: c }) => c.deleteWithServer(cipherId(1), USER)],
  ["deleteManyWithServer", ({ cipherService: c }) => c.deleteManyWithServer([cipherId(1)], USER)],
  ["softDeleteWithServer", ({ cipherService: c }) => c.softDeleteWithServer(cipherId(1), USER)],
  [
    "softDeleteManyWithServer",
    ({ cipherService: c }) => c.softDeleteManyWithServer([cipherId(1)], USER),
  ],
  ["restoreWithServer", ({ cipherService: c }) => c.restoreWithServer(cipherId(1), USER)],
  ["restoreManyWithServer", ({ cipherService: c }) => c.restoreManyWithServer([cipherId(1)], USER)],
];

describe.each(BACKENDS)("cipher races on %s", (backend) => {
  const onlyChrome = backend === Backend.Chrome ? describe : describe.skip;

  let h: CipherRaceHarness;
  let popup: PopupContext;

  const start = async (stored?: number[]) => {
    h = await CipherRaceHarness.create(backend, stored);
    popup = await h.openPopup();
  };

  beforeEach(() => start());
  afterEach(() => h.dispose());

  /** Runs `second` at every offset into `first`, each time on a new extension. */
  const atEveryOffset = async (
    first: () => Promise<unknown>,
    second: () => Promise<unknown>,
    check: () => Promise<void> = () => h.expectConsistent(),
  ) => {
    for (const offset of OFFSETS_MS) {
      h.dispose();
      await start();
      const running = first();
      await h.advance(offset);
      const overlapping = second();
      await h.drive(Promise.allSettled([running, overlapping]));
      try {
        await check();
      } catch (error) {
        throw new Error(`Started ${offset} ms apart: ${(error as Error).message}`);
      }
    }
  };

  const fullSync = () => h.start(h.background, ({ syncService }) => syncService.fullSync(true));
  const popupSync = () => h.start(popup, ({ syncService }) => syncService.fullSync(true));
  const notify = (n: number) => {
    const notification = h.changeOnServer(n);
    return () =>
      h.start(h.background, ({ syncService }) =>
        syncService.syncUpsertCipher(notification, true, USER),
      );
  };

  it("shows the background's vault in the popup", async () => {
    await h.expectConsistent();
    await h.expectSynced();

    expect(popup.list.latest).toHaveLength(2);
  });

  it("shows an empty vault as empty", async () => {
    h.dispose();
    await start([]);
    await h.inBackground(({ syncService }) => syncService.fullSync(true));

    await h.expectConsistent();
    expect(popup.list.latest).toEqual([]);
  });

  // The write stores what is already stored. Chrome reports no change, so nothing but the service
  // itself decrypts the cleared views again.
  describe("identical writes", () => {
    it("upsert", async () => {
      await h.inBackground(({ cipherService }) =>
        cipherService.upsert([h.serverCipher(1), h.serverCipher(2)], USER),
      );
      await h.expectConsistent();
    });

    it("replace", async () => {
      await h.inBackground(({ cipherService }) => cipherService.replace(h.serverData(USER), USER));
      await h.expectConsistent();
    });

    it("updateUserFields", async () => {
      const { folderId, favorite, archivedDate } = h.serverCipher(1);
      for (let i = 0; i < 2; i++) {
        await h.inBackground(({ cipherService }) =>
          cipherService.updateUserFields(cipherId(1), { folderId, favorite, archivedDate }, USER),
        );
      }
      await h.expectConsistent();
    });

    it("two notifications for one cipher that fetch the same version", async () => {
      h.hold(Gate.Api);
      const save = notify(1);
      const both = [save(), save()];
      await h.settle();
      expect(h.pending(Gate.Api)).toBe(2);

      h.releaseNext(Gate.Api);
      await h.settle();
      h.release(Gate.Api);
      await h.drive(Promise.all(both));

      await h.expectConsistent();
      await h.expectSynced();
    });

    // Only the recovery timer refills the views: the SDK write bypasses the service's own check
    // for a missing storage event.
    it.each(["background", "popup"])(
      "move to the folder the item is in, from the %s",
      async (from) => {
        const move = (target: Writer) =>
          target.cipherService.moveManyWithServer([cipherId(1)], FOLDER, USER);
        for (let i = 0; i < 2; i++) {
          await h.drive(h.start<Writer, unknown>(from === "popup" ? popup : h.background, move));
          await h.settle();
        }

        await h.expectConsistent(Recovery.Eventual);
        await h.expectSynced();
      },
    );
  });

  describe("sync", () => {
    it("overlapping full syncs", async () => {
      await atEveryOffset(fullSync, fullSync);
    });

    // The views recover from an identical write on their own, so this checks the work itself.
    it("overlapping full syncs store their shared response once", async () => {
      h.hold(Gate.Api);
      const replace = jest.spyOn(h.background.cipherService, "replace");
      const both = [fullSync(), fullSync()];
      await h.settle();
      h.release(Gate.Api);
      await h.drive(Promise.all(both));

      expect(h.server.syncRequests).toBe(1);
      expect(replace).toHaveBeenCalledTimes(1);
    });

    it("a popup sync during a background sync", async () => {
      await atEveryOffset(fullSync, popupSync);
    });

    it("a notification during a full sync", async () => {
      await atEveryOffset(fullSync, () => notify(1)());
    });

    it("a full sync during a notification", async () => {
      await atEveryOffset(() => notify(1)(), fullSync);
    });

    it("notifications for two ciphers", async () => {
      await atEveryOffset(
        () => notify(1)(),
        () => notify(2)(),
      );
    });

    it("a delete during a full sync", async () => {
      await atEveryOffset(fullSync, () =>
        h.start(popup, ({ cipherService }) => cipherService.deleteWithServer(cipherId(1), USER)),
      );
    });
  });

  describe("server writes", () => {
    const from = (name: string): Writer => (name === "popup" ? popup : h.background);

    describe.each(["background", "popup"])("from the %s", (name) => {
      it.each(SERVER_WRITES)("%s", async (_method, write) => {
        await h.drive(h.start(from(name), write));

        await h.expectConsistent();
        await h.expectSynced();
      });

      it.each(SERVER_WRITES)("%s that fails", async (_method, write) => {
        h.failNext(Gate.ServerWrite);
        await expect(h.drive(h.start(from(name), write))).rejects.toThrow("Failed by the test");

        await h.expectConsistent();
        await h.expectSynced();
      });
    });

    it("one fails while another is on its way", async () => {
      h.hold(Gate.ServerWrite);
      const failing = h.start(popup, ({ cipherService }) =>
        cipherService.updateWithServer(viewOf(1), USER),
      );
      const saving = h.start(popup, ({ cipherService }) =>
        cipherService.updateWithServer(viewOf(2), USER),
      );
      await h.settle();
      h.releaseNext(Gate.ServerWrite, 0, Outcome.Fail);
      await h.settle();
      h.release(Gate.ServerWrite);
      await h.drive(Promise.allSettled([failing, saving]));

      await h.expectConsistent();
      await h.expectSynced();
    });

    it("a save in the popup during a background sync", async () => {
      await atEveryOffset(fullSync, () =>
        h.start(popup, ({ cipherService }) => cipherService.updateWithServer(viewOf(1), USER)),
      );
    });
  });

  describe("clearing and refilling", () => {
    // The clear waits for a write over the popup's storage port, which a busy background delays.
    it("keeps list views that arrive while the popup clears", async () => {
      h.hold(Channel.ToBackground);
      const clearing = h.start(popup, ({ cipherService }) => cipherService.clearCache(USER));
      await h.drive(notify(1)());
      await h.settle();
      h.release(Channel.ToBackground);
      await h.drive(clearing);

      await h.expectConsistent();
    });

    it("a decrypt that finishes after a clear", async () => {
      h.hold(Gate.Decrypt);
      const saving = notify(1)();
      await h.settle();
      await h.inBackground(({ cipherService }) => cipherService.clearCache(USER));
      h.release(Gate.Decrypt);
      await h.drive(saving);

      await h.expectConsistent();
    });

    it("a clear at any point of a write", async () => {
      await atEveryOffset(
        () => notify(1)(),
        () => h.start(h.background, ({ cipherService }) => cipherService.clearCache(USER)),
        () => h.expectConsistent(Recovery.Eventual),
      );
    });

    it("two clears around one write", async () => {
      const clear = () => h.inBackground(({ cipherService }) => cipherService.clearCache(USER));
      await clear();
      const saving = notify(1)();
      await clear();
      await h.drive(saving);

      await h.expectConsistent(Recovery.Eventual);
    });

    it("a clear that nothing follows", async () => {
      await h.inPopup(popup, ({ cipherService }) => cipherService.clearCache(USER));
      expect(popup.list.latest).toBeNull();

      await h.expectConsistent(Recovery.Eventual);
    });
  });

  describe("messages", () => {
    it("a reply that arrives after the popup cleared", async () => {
      h.hold(Channel.Response);
      await h.drive(notify(1)());
      await h.settle();
      await h.inPopup(popup, ({ cipherService }) => cipherService.clearCache(USER));
      h.release(Channel.Response);

      await h.expectConsistent(Recovery.Eventual);
    });

    it("replies out of order", async () => {
      h.hold(Channel.Response);
      await h.drive(notify(1)());
      await h.settle();
      await h.drive(notify(1)());
      await h.settle();
      while (h.pending(Channel.Response) > 0) {
        h.releaseNext(Channel.Response, h.pending(Channel.Response) - 1);
        await h.settle();
      }
      h.release(Channel.Response);

      await h.expectConsistent();
    });

    it("an announcement sent before the popup listens", async () => {
      h.closePopup(popup);
      h.hold(Channel.Message);
      await h.drive(notify(1)());
      popup = await h.openPopup();
      h.release(Channel.Message);

      await h.expectConsistent();
    });

    it("storage events that arrive after the announcement", async () => {
      h.hold(Channel.Storage);
      const saving = notify(1)();
      await h.settle();
      h.release(Channel.Storage);
      await h.drive(saving);

      await h.expectConsistent();
    });
  });

  describe("popup lifecycle", () => {
    it("opens while the background decrypts", async () => {
      h.closePopup(popup);
      h.hold(Gate.Decrypt);
      const saving = notify(1)();
      await h.settle();
      popup = await h.openPopup();
      expect(popup.list.latest).toBeUndefined();
      h.release(Gate.Decrypt);
      await h.drive(saving);

      await h.expectConsistent();
    });

    it("opens after an identical write", async () => {
      h.closePopup(popup);
      await h.inBackground(({ cipherService }) => cipherService.upsert([h.serverCipher(1)], USER));
      popup = await h.openPopup();

      await h.expectConsistent();
    });

    it("closes with a request on its way", async () => {
      h.hold(Channel.Response);
      await h.drive(notify(1)());
      await h.settle();
      h.closePopup(popup);
      h.release(Channel.Response);
      popup = await h.openPopup();

      await h.expectConsistent();
    });

    it("closes during its own save", async () => {
      for (const offset of OFFSETS_MS) {
        h.dispose();
        await start();
        void h.start(popup, ({ cipherService }) => cipherService.updateWithServer(viewOf(1), USER));
        await h.advance(offset);
        h.closePopup(popup);
        popup = await h.openPopup();

        await h.expectConsistent(Recovery.Eventual);
      }
    });

    it("saves in one of two popups", async () => {
      await h.openPopup();
      await h.inPopup(popup, ({ cipherService }) =>
        cipherService.updateWithServer(viewOf(1), USER),
      );

      await h.expectConsistent();
    });
  });

  onlyChrome("service worker restart", () => {
    it("with an open popup", async () => {
      h.restartBackground();

      await h.expectConsistent();
    });

    it("before the popup opens", async () => {
      h.closePopup(popup);
      h.restartBackground();
      popup = await h.openPopup();

      await h.expectConsistent();
    });

    it("with a popup that opens before the background answers", async () => {
      h.closePopup(popup);
      h.restartBackground(HANDLERS_AFTER_MS);
      popup = await h.openPopup();
      expect(popup.list.latest).toBeNull();
      await h.advance(HANDLERS_AFTER_MS);

      await h.expectConsistent();
    });
  });

  describe("lock", () => {
    it("clears the views and decrypts nothing", async () => {
      const decrypts = h.decrypts;
      await h.lock();
      await h.drive(notify(1)());

      await h.expectConsistent(Recovery.Eventual);
      expect(h.decrypts).toBe(decrypts);
    });

    it("shows the vault again after an unlock", async () => {
      await h.lock();
      h.unlock();

      await h.expectConsistent();
    });

    it("an unlock after a sync while locked", async () => {
      await h.lock();
      await h.inBackground(({ syncService }) => syncService.fullSync(true));
      h.unlock();

      await h.expectConsistent();
    });
  });

  describe("accounts", () => {
    it("a write for another account keeps the active account's views", async () => {
      h.background.list.reset();
      await h.inBackground(async ({ cipherService }) => {
        await cipherService.softDelete(cipherId(99), OTHER_USER);
        await cipherService.delete(cipherId(99), OTHER_USER);
      });

      await h.expectConsistent();
      expect(h.background.list.emitted).not.toContain(null);
    });

    it("a switch at any point of a save", async () => {
      await atEveryOffset(
        () =>
          h.start(h.background, ({ cipherService }) =>
            cipherService.updateWithServer(viewOf(1), USER),
          ),
        () => h.startSwitch(OTHER_USER),
      );
      await h.switchAccount(USER);
      await h.expectConsistent();
    });
  });

  describe("decrypt", () => {
    it("newer data replaces a decrypt in progress", async () => {
      h.hold(Gate.Decrypt);
      const saves = [notify(1)()];
      await h.settle();
      saves.push(notify(1)());
      await h.settle();
      h.release(Gate.Decrypt);
      await h.drive(Promise.all(saves));

      await h.expectConsistent();
      await h.expectSynced();
    });

    it("takes longer than the recovery time", async () => {
      h.hold(Gate.Decrypt);
      const saving = notify(1)();
      await h.advance(2 * CLEARED_VIEWS_RECOVERY_MS);
      h.release(Gate.Decrypt);
      await h.drive(saving);

      await h.expectConsistent();
    });

    it("the next change recovers from a failed decrypt", async () => {
      h.hold(Gate.Decrypt);
      await h.drive(notify(1)());
      await h.settle();
      h.release(Gate.Decrypt, Outcome.Fail);
      await h.settle();
      await h.drive(notify(1)());

      await h.expectConsistent();
    });
  });

  describe("localData", () => {
    const use = () =>
      h.start(h.background, ({ cipherService }) =>
        cipherService.updateLastUsedDate(cipherId(1), USER),
      );

    it("a use at any point of a save", async () => {
      await atEveryOffset(() => notify(1)(), use);
    });

    it("a use during a decrypt", async () => {
      h.hold(Gate.Decrypt);
      const saving = notify(1)();
      await h.settle();
      await h.drive(use());
      h.release(Gate.Decrypt);
      await h.drive(saving);

      await h.expectConsistent();
    });
  });

  // Bugs on main. `it.failing` turns red once the bug is fixed: change it to `it` then.
  describe("known bugs", () => {
    // `cipherListViewsIncludingRestricted$` emits null for a decrypt that fails as a whole, and the
    // recovery timer only runs after a clear. Nothing decrypts again until the ciphers or keys change
    // or the views are cleared.
    it.failing("list views come back after a failed decrypt", async () => {
      h.hold(Gate.Decrypt);
      await h.drive(notify(1)());
      await h.settle();
      h.release(Gate.Decrypt, Outcome.Fail);
      await h.advance(3 * CLEARED_VIEWS_RECOVERY_MS);

      expect(h.background.list.latest).toEqual(await h.stored());
    });

    // The recovery timer started by the lock's clear keeps running through the unlock.
    it.failing("an unlock soon after a lock decrypts once", async () => {
      h.closePopup(popup);
      await h.lock();
      await h.advance(CLEARED_VIEWS_RECOVERY_MS / 2);
      h.unlock();
      await h.settle();
      const decrypts = h.decrypts;
      await h.advance(CLEARED_VIEWS_RECOVERY_MS);

      expect(h.decrypts).toBe(decrypts);
    });

    // The popup's recovery timer fetches while the background still decrypts the saved item, and the
    // background answers with the views from before the save.
    it.failing("a slow save does not bring back the old item", async () => {
      const [old] = popup.list.latest!;
      h.hold(Gate.ServerWrite);
      const saving = h.start(popup, ({ cipherService }) =>
        cipherService.updateWithServer(viewOf(1), USER),
      );
      await h.advance(CLEARED_VIEWS_RECOVERY_MS - 1000);
      h.hold(Gate.Decrypt);
      h.release(Gate.ServerWrite);
      await h.drive(saving);
      popup.list.reset();
      await h.advance(2000);
      h.release(Gate.Decrypt);
      await h.settle();

      expect(popup.list.emitted.flat()).not.toContain(old);
    });

    // `onWriteFailed` fetches, and does not cancel the recovery timer, which fetches again.
    it.failing("a failed save fetches the list views once", async () => {
      const send = jest.spyOn(BrowserApi, "sendMessageWithResponse");
      h.failNext(Gate.ServerWrite);
      const saving = h.start(popup, ({ cipherService }) =>
        cipherService.updateWithServer(viewOf(1), USER),
      );
      await h.drive(Promise.allSettled([saving]));
      await h.advance(2 * CLEARED_VIEWS_RECOVERY_MS);
      const fetches = send.mock.calls.filter(([command]) => command === GET_CIPHER_LIST_VIEWS);
      send.mockRestore();

      expect(fetches).toHaveLength(1);
    });

    // `DefaultSyncService.syncCiphers` removes the stored ciphers, then writes the new ones. The vault
    // stays empty when the service worker ends in between. A later sync only restores it if it is
    // forced or the server has a newer revision, see `DefaultSyncService.needsSyncing`.
    (backend === Backend.Chrome ? it.failing : it.skip)(
      "a service worker restart during a sync keeps the ciphers",
      async () => {
        for (const offset of OFFSETS_MS) {
          h.dispose();
          h = await CipherRaceHarness.create(backend);
          void fullSync();
          await h.advance(offset);
          h.restartBackground();
          await h.settle();

          await h.expectSynced();
        }
      },
    );

    // The popup's `ForegroundMemoryStorageService` keeps the port of the old service worker, so
    // clearing the decrypted state before the write throws.
    (backend === Backend.Chrome ? it.failing : it.skip)(
      "a popup saves after a service worker restart",
      async () => {
        h.restartBackground();
        await h.settle();
        await h.inPopup(popup, ({ cipherService }) =>
          cipherService.updateWithServer(viewOf(1), USER),
        );

        await h.expectConsistent();
      },
    );
  });
});
