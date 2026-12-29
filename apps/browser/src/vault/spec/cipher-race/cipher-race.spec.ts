import { CLEARED_VIEWS_RECOVERY_MS } from "@bitwarden/common/vault/services/cipher.service";

import { Backend, Channel } from "../../../../spec/fake-extension/fake-extension";
import { BrowserApi } from "../../../platform/browser/browser-api";
import { GET_CIPHER_LIST_VIEWS } from "../../services/foreground-cipher.service";

import { CipherRaceHarness } from "./cipher-race.harness";
import { Step, STEP_ERROR } from "./pause";
import { BackgroundContext, PopupContext, RaceContext } from "./race-context";
import { OTHER_USER, OTHER_USER_ITEM, USER } from "./test-data";

/** Covers the whole duration of a sync or a save, which take one storage or message step per ms. */
const LONGEST_ACTION_MS = 24;
const HANDLERS_AFTER_MS = 500;

/** Every kind of save that clears the views before it writes to the server. */
const SERVER_WRITES: [string, (context: RaceContext) => Promise<unknown>][] = [
  ["create", (context) => context.create(3)],
  ["save", (context) => context.save(1)],
  ["move to a folder", (context) => context.moveToFolder(1)],
  ["delete", (context) => context.delete(1)],
  ["delete many", (context) => context.deleteMany(1)],
  ["trash", (context) => context.trash(1)],
  ["trash many", (context) => context.trashMany(1)],
  ["restore", (context) => context.restore(1)],
  ["restore many", (context) => context.restoreMany(1)],
];

describe.each(Object.values(Backend))("cipher races on %s", (backend) => {
  const describeOnChrome = backend === Backend.Chrome ? describe : describe.skip;
  const itFailsOnChrome = backend === Backend.Chrome ? it.failing : it.skip;

  let harness: CipherRaceHarness;
  let background: BackgroundContext;
  let popup: PopupContext;

  beforeEach(async () => {
    await startExtension();
  });

  afterEach(() => {
    harness.dispose();
  });

  async function startExtension(items?: number[]) {
    harness = await CipherRaceHarness.create(backend, items);
    background = harness.background;
    popup = await harness.openPopup();
  }

  function contextNamed(name: string): RaceContext {
    return name === "popup" ? popup : background;
  }

  /** Runs `test` once per ms of the longest action, each time on a new extension. */
  async function atEveryPoint(test: (offsetMs: number) => Promise<void>) {
    for (let offsetMs = 0; offsetMs <= LONGEST_ACTION_MS; offsetMs++) {
      harness.dispose();
      await startExtension();

      try {
        await test(offsetMs);
      } catch (error) {
        throw new Error(`At ${offsetMs} ms: ${(error as Error).message}`);
      }
    }
  }

  it("shows the background's vault in the popup", async () => {
    await harness.expectViewsMatchDisk();
    await harness.expectDiskMatchesServer();
    expect(popup.listViews.latest).toHaveLength(2);
  });

  it("shows an empty vault as empty", async () => {
    // An account without items
    harness.dispose();
    await startExtension([]);

    await harness.finish(background.sync());

    // An empty list, not null
    await harness.expectViewsMatchDisk();
    expect(popup.listViews.latest).toEqual([]);
  });

  describe("two actions at once", () => {
    const actions = {
      "background sync": () => background.sync(),
      "popup sync": () => popup.sync(),
      "change notification": () => background.receiveChange(1),
      "notification for another item": () => background.receiveChange(2),
      "background save": () => background.save(1),
      "popup save": () => popup.save(1),
      "popup delete": () => popup.delete(1),
      "last used update": () => background.use(1),
      "cache clear": () => background.clearViews(),
      "account switch": () => harness.switchAccount(OTHER_USER),
    };

    const checks = {
      "right away": () => harness.expectViewsMatchDisk(),
      "after the recovery time": () => harness.expectViewsMatchDiskAfterRecovery(),
      "for both accounts": async () => {
        await harness.expectViewsMatchDisk();
        await harness.finish(harness.switchAccount(USER));
        await harness.expectViewsMatchDisk();
      },
    };

    const overlaps: [keyof typeof actions, keyof typeof actions, keyof typeof checks][] = [
      ["background sync", "background sync", "right away"],
      ["background sync", "popup sync", "right away"],
      ["background sync", "change notification", "right away"],
      ["background sync", "popup save", "right away"],
      ["background sync", "popup delete", "right away"],
      ["change notification", "background sync", "right away"],
      ["change notification", "notification for another item", "right away"],
      ["change notification", "last used update", "right away"],
      ["change notification", "cache clear", "after the recovery time"],
      ["background save", "account switch", "for both accounts"],
    ];

    it.each(overlaps)(
      "%s, then %s at every point: views match the disk %s",
      async (first, second, check) => {
        await atEveryPoint(async (offsetMs) => {
          // The second action starts in the middle of the first
          const firstAction = actions[first]();
          await harness.advance(offsetMs);
          const secondAction = actions[second]();
          await harness.finish(firstAction, secondAction);

          await checks[check]();
        });
      },
    );
  });

  // The write stores what is already stored. Chrome reports no change, so nothing but the service
  // itself decrypts the cleared views again.
  describe("identical writes", () => {
    it("shows the items after storing one that is already stored", async () => {
      await harness.finish(background.store(1, 2));

      await harness.expectViewsMatchDisk();
    });

    it("shows the items after replacing them with the same ones", async () => {
      await harness.finish(background.replaceAll());

      await harness.expectViewsMatchDisk();
    });

    it("shows the items after storing the same user fields twice", async () => {
      await harness.finish(background.storeUserFields(1));
      await harness.finish(background.storeUserFields(1));

      await harness.expectViewsMatchDisk();
    });

    it("shows the new item when two notifications fetch the same version", async () => {
      // Both notifications wait for the server's reply
      const replies = harness.pause(Step.ApiReply);
      const notification = harness.server.change(1);
      const first = background.receive(notification);
      const second = background.receive(notification);
      await harness.settle();
      expect(replies.waiting).toBe(2);

      // The second reply arrives once the first is stored
      replies.finishNext();
      await harness.settle();
      replies.finish();
      await harness.finish(first, second);

      // Popup and background show the new version
      await harness.expectViewsMatchDisk();
      await harness.expectDiskMatchesServer();
    });

    // Only the recovery timer refills the views: the SDK write bypasses the service's own check
    // for a missing storage event.
    it.each(["background", "popup"])(
      "shows the items after the %s moves one to the folder it is in",
      async (name) => {
        // The first move changes the folder
        await harness.finish(contextNamed(name).moveToFolder(1));
        await harness.settle();

        // The second one changes nothing
        await harness.finish(contextNamed(name).moveToFolder(1));
        await harness.settle();

        await harness.expectViewsMatchDiskAfterRecovery();
        await harness.expectDiskMatchesServer();
      },
    );
  });

  // The views recover from an identical write on their own, so this checks the work itself.
  it("stores the response that overlapping syncs share once", async () => {
    // Two syncs wait for one reply
    const replies = harness.pause(Step.ApiReply);
    const replace = jest.spyOn(background.cipherService, "replace");
    const first = background.sync();
    const second = background.sync();
    await harness.settle();

    replies.finish();
    await harness.finish(first, second);

    // One request, stored once
    expect(harness.server.syncRequests).toBe(1);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  describe("server writes", () => {
    describe.each(["background", "popup"])("from the %s", (name) => {
      it.each(SERVER_WRITES)("shows the result of: %s", async (_name, write) => {
        await harness.finish(write(contextNamed(name)));

        await harness.expectViewsMatchDisk();
        await harness.expectDiskMatchesServer();
      });

      it.each(SERVER_WRITES)("shows the old items after a failed: %s", async (_name, write) => {
        // The server rejects the write
        harness.failNext(Step.ServerWrite);
        await expect(harness.finish(write(contextNamed(name)))).rejects.toThrow(STEP_ERROR);

        // The items are back, although nothing was stored
        await harness.expectViewsMatchDisk();
        await harness.expectDiskMatchesServer();
      });
    });

    it("shows the saved item when another save fails before it", async () => {
      // Two saves wait for the server
      const writes = harness.pause(Step.ServerWrite);
      const failing = popup.save(1);
      const saving = popup.save(2);
      await harness.settle();

      // The first one fails, then the second one succeeds
      writes.failNext();
      await expect(harness.finish(failing)).rejects.toThrow(STEP_ERROR);
      await harness.settle();
      writes.finish();
      await harness.finish(saving);

      await harness.expectViewsMatchDisk();
      await harness.expectDiskMatchesServer();
    });
  });

  describe("cleared views", () => {
    // The clear waits for a write over the popup's storage port, which a busy background delays.
    it("keeps list views that arrive while the popup clears", async () => {
      // The popup's clear waits for the background
      const port = harness.pauseChannel(Channel.ToBackground);
      const clearing = popup.clearViews();

      // New views arrive, then the clear finishes
      await harness.finish(background.receiveChange(1));
      await harness.settle();
      port.finish();
      await harness.finish(clearing);

      await harness.expectViewsMatchDisk();
    });

    it("shows the new item when its decrypt finishes after a clear", async () => {
      // A new item is stored, its decrypt is still running
      const decrypts = harness.pause(Step.Decrypt);
      const receiving = background.receiveChange(1);
      await harness.settle();

      // The views are cleared before the decrypt finishes
      await harness.finish(background.clearViews());
      decrypts.finish();
      await harness.finish(receiving);

      await harness.expectViewsMatchDisk();
    });

    it("shows the new item after a clear before and during its write", async () => {
      await harness.finish(background.clearViews());
      const receiving = background.receiveChange(1);
      await harness.finish(background.clearViews());
      await harness.finish(receiving);

      await harness.expectViewsMatchDiskAfterRecovery();
    });

    it("shows the items again when nothing follows a clear", async () => {
      await harness.finish(popup.clearViews());
      expect(popup.listViews.latest).toBeNull();

      await harness.expectViewsMatchDiskAfterRecovery();
    });
  });

  describe("messages", () => {
    it("shows the items when a reply arrives after the popup cleared", async () => {
      // The background's reply with the new views is on its way
      const responses = harness.pauseChannel(Channel.Response);
      await harness.finish(background.receiveChange(1));
      await harness.settle();

      // The popup clears its views before the reply arrives
      await harness.finish(popup.clearViews());
      responses.finish();

      await harness.expectViewsMatchDiskAfterRecovery();
    });

    it("shows the newest item when replies arrive in reverse", async () => {
      // Replies for two changes are on their way
      const responses = harness.pauseChannel(Channel.Response);
      await harness.finish(background.receiveChange(1));
      await harness.settle();
      await harness.finish(background.receiveChange(1));
      await harness.settle();

      // The newest one arrives first
      while (responses.waiting > 0) {
        responses.finishNext(responses.waiting - 1);
        await harness.settle();
      }
      responses.finish();

      await harness.expectViewsMatchDisk();
    });

    it("shows the new item when it was announced before the popup opened", async () => {
      // The announcement waits while the popup opens
      harness.closePopup(popup);
      const messages = harness.pauseChannel(Channel.Message);
      await harness.finish(background.receiveChange(1));
      popup = await harness.openPopup();

      messages.finish();

      await harness.expectViewsMatchDisk();
    });

    it("shows the new item when storage events arrive late", async () => {
      // The item is stored, but no context knows yet
      const storageEvents = harness.pauseChannel(Channel.Storage);
      const receiving = background.receiveChange(1);
      await harness.settle();

      storageEvents.finish();
      await harness.finish(receiving);

      await harness.expectViewsMatchDisk();
    });
  });

  describe("popup lifecycle", () => {
    it("shows the items when the popup opens during a decrypt", async () => {
      // The background decrypts a new item
      harness.closePopup(popup);
      const decrypts = harness.pause(Step.Decrypt);
      const receiving = background.receiveChange(1);
      await harness.settle();

      // The popup opens and has nothing to show yet
      popup = await harness.openPopup();
      expect(popup.listViews.latest).toBeUndefined();

      decrypts.finish();
      await harness.finish(receiving);

      await harness.expectViewsMatchDisk();
    });

    it("shows the items when the popup opens after an identical write", async () => {
      harness.closePopup(popup);
      await harness.finish(background.store(1));

      popup = await harness.openPopup();

      await harness.expectViewsMatchDisk();
    });

    it("shows the items in a new popup when the last one closed during a request", async () => {
      // The popup closes before the reply to its request arrives
      const responses = harness.pauseChannel(Channel.Response);
      await harness.finish(background.receiveChange(1));
      await harness.settle();
      harness.closePopup(popup);
      responses.finish();

      popup = await harness.openPopup();

      await harness.expectViewsMatchDisk();
    });

    it("shows the items in a new popup when the last one closed at any point of a save", async () => {
      await atEveryPoint(async (offsetMs) => {
        // The popup closes in the middle of its save
        void popup.save(1);
        await harness.advance(offsetMs);
        harness.closePopup(popup);

        popup = await harness.openPopup();

        await harness.expectViewsMatchDiskAfterRecovery();
      });
    });

    it("shows a save of one popup in the other", async () => {
      await harness.openPopup();

      await harness.finish(popup.save(1));

      await harness.expectViewsMatchDisk();
    });
  });

  describeOnChrome("service worker restart", () => {
    it("keeps the items of an open popup", async () => {
      harness.restartBackground();

      await harness.expectViewsMatchDisk();
    });

    it("shows the items in a popup that opens afterwards", async () => {
      harness.closePopup(popup);
      harness.restartBackground();

      popup = await harness.openPopup();

      await harness.expectViewsMatchDisk();
    });

    it("shows the items in a popup that opened before the background answers", async () => {
      // The new service worker does not answer requests for list views yet
      harness.closePopup(popup);
      harness.restartBackground(HANDLERS_AFTER_MS);
      popup = await harness.openPopup();
      expect(popup.listViews.latest).toBeNull();

      await harness.advance(HANDLERS_AFTER_MS);

      await harness.expectViewsMatchDisk();
    });
  });

  describe("lock", () => {
    it("has no views and decrypts nothing while locked", async () => {
      await harness.finish(harness.lock());

      // A change arrives while locked
      const decryptsBefore = harness.decrypts;
      await harness.finish(background.receiveChange(1));

      await harness.expectNoViewsInBackground();
      expect(harness.decrypts).toBe(decryptsBefore);
    });

    it("shows the items after an unlock", async () => {
      await harness.finish(harness.lock());

      harness.unlock();

      await harness.expectViewsMatchDisk();
    });

    it("shows the synced items after an unlock when the sync ran while locked", async () => {
      await harness.finish(harness.lock());
      await harness.finish(background.sync());

      harness.unlock();

      await harness.expectViewsMatchDisk();
    });
  });

  it("keeps the active account's views during a write for another account", async () => {
    background.listViews.forgetEarlier();

    await harness.finish(background.trashStored(OTHER_USER_ITEM, OTHER_USER));
    await harness.finish(background.deleteStored(OTHER_USER_ITEM, OTHER_USER));

    // The views were never cleared
    await harness.expectViewsMatchDisk();
    expect(background.listViews.emitted).not.toContain(null);
  });

  describe("decrypt", () => {
    it("shows the newest item when it is stored during a decrypt", async () => {
      // Two versions of an item are stored, neither is decrypted
      const decrypts = harness.pause(Step.Decrypt);
      const first = background.receiveChange(1);
      await harness.settle();
      const second = background.receiveChange(1);
      await harness.settle();

      decrypts.finish();
      await harness.finish(first, second);

      await harness.expectViewsMatchDisk();
      await harness.expectDiskMatchesServer();
    });

    it("shows the new item when its decrypt takes longer than the recovery time", async () => {
      const decrypts = harness.pause(Step.Decrypt);
      const receiving = background.receiveChange(1);
      await harness.advance(2 * CLEARED_VIEWS_RECOVERY_MS);

      decrypts.finish();
      await harness.finish(receiving);

      await harness.expectViewsMatchDisk();
    });

    it("shows the items after the next change when a decrypt failed", async () => {
      // The decrypt of a new item fails
      const decrypts = harness.pause(Step.Decrypt);
      await harness.finish(background.receiveChange(1));
      await harness.settle();
      decrypts.fail();
      await harness.settle();

      await harness.finish(background.receiveChange(1));

      await harness.expectViewsMatchDisk();
    });

    it("shows the new item when it is used during its decrypt", async () => {
      // A new item is stored, its decrypt is still running
      const decrypts = harness.pause(Step.Decrypt);
      const receiving = background.receiveChange(1);
      await harness.settle();

      // The last used date changes before the decrypt finishes
      await harness.finish(background.use(1));
      decrypts.finish();
      await harness.finish(receiving);

      await harness.expectViewsMatchDisk();
    });
  });

  // Bugs on main. `it.failing` turns red once the bug is fixed: change it to `it` then.
  describe("known bugs", () => {
    // `cipherListViewsIncludingRestricted$` emits null for a decrypt that fails as a whole, and the
    // recovery timer only runs after a clear. Nothing decrypts again until the ciphers or keys
    // change or the views are cleared.
    it.failing("shows the items again after a failed decrypt", async () => {
      // The decrypt of a new item fails
      const decrypts = harness.pause(Step.Decrypt);
      await harness.finish(background.receiveChange(1));
      await harness.settle();
      decrypts.fail();

      await harness.advance(3 * CLEARED_VIEWS_RECOVERY_MS);

      expect(background.listViews.latest).toEqual(await harness.itemsOnDisk());
    });

    // The recovery timer started by the lock's clear keeps running through the unlock.
    it.failing("decrypts once for an unlock soon after a lock", async () => {
      // The unlock comes before the lock's recovery timer is due
      harness.closePopup(popup);
      await harness.finish(harness.lock());
      await harness.advance(CLEARED_VIEWS_RECOVERY_MS / 2);
      harness.unlock();
      await harness.settle();

      // The timer is due
      const decryptsAfterUnlock = harness.decrypts;
      await harness.advance(CLEARED_VIEWS_RECOVERY_MS);

      expect(harness.decrypts).toBe(decryptsAfterUnlock);
    });

    // The popup's recovery timer fetches while the background still decrypts the saved item, and the
    // background answers with the views from before the save.
    it.failing("does not bring back the old item after a slow save", async () => {
      const [oldItem] = popup.listViews.latest!;

      // The server answers just before the popup's recovery timer is due
      const writes = harness.pause(Step.ServerWrite);
      const saving = popup.save(1);
      await harness.advance(CLEARED_VIEWS_RECOVERY_MS - 1000);
      const decrypts = harness.pause(Step.Decrypt);
      writes.finish();
      await harness.finish(saving);

      // The timer is due while the background decrypts the saved item
      popup.listViews.forgetEarlier();
      await harness.advance(2000);
      decrypts.finish();
      await harness.settle();

      expect(popup.listViews.emitted.flat()).not.toContain(oldItem);
    });

    // `onWriteFailed` fetches, and does not cancel the recovery timer, which fetches again.
    it.failing("fetches the list views once after a failed save", async () => {
      const sendMessage = jest.spyOn(BrowserApi, "sendMessageWithResponse");
      harness.failNext(Step.ServerWrite);
      await expect(harness.finish(popup.save(1))).rejects.toThrow(STEP_ERROR);

      await harness.advance(2 * CLEARED_VIEWS_RECOVERY_MS);

      const fetches = sendMessage.mock.calls.filter(
        ([command]) => command === GET_CIPHER_LIST_VIEWS,
      );
      sendMessage.mockRestore();
      expect(fetches).toHaveLength(1);
    });

    // `DefaultSyncService.syncCiphers` removes the stored ciphers, then writes the new ones. The vault
    // stays empty when the service worker ends in between. A later sync only restores it if it is
    // forced or the server has a newer revision, see `DefaultSyncService.needsSyncing`.
    itFailsOnChrome("keeps the items when the service worker restarts during a sync", async () => {
      await atEveryPoint(async (offsetMs) => {
        void background.sync();
        await harness.advance(offsetMs);
        harness.restartBackground();
        await harness.settle();

        await harness.expectDiskMatchesServer();
      });
    });

    // The popup's `ForegroundMemoryStorageService` keeps the port of the old service worker, so
    // clearing the decrypted state before the write throws.
    itFailsOnChrome("saves in a popup that outlived the service worker", async () => {
      harness.restartBackground();
      await harness.settle();

      await harness.finish(popup.save(1));

      await harness.expectViewsMatchDisk();
    });
  });
});
