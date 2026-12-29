import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { CipherDecryptionKeys, KeyService } from "@bitwarden/key-management";
import { CipherListView } from "@bitwarden/sdk-internal";
import {
  DefaultActiveUserStateProvider,
  DefaultGlobalStateProvider,
  DefaultSingleUserStateProvider,
  DefaultStateEventRegistrarService,
  DefaultStateProvider,
  InlineDerivedStateProvider,
} from "@bitwarden/state-internal";
import { StorageServiceProvider } from "@bitwarden/storage-core";
import { FakeStorageService, UpdateMode } from "@bitwarden/storage-test-utils";

import { mockAccountServiceWith } from "../../../spec/fake-account-service";
import { LogService } from "../../platform/abstractions/log.service";
import { CipherId, UserId } from "../../types/guid";
import { CipherEncryptionService } from "../abstractions/cipher-encryption.service";
import { CipherSdkService } from "../abstractions/cipher-sdk.service";
import { CipherType } from "../enums/cipher-type";
import { CipherData } from "../models/data/cipher.data";
import { Cipher } from "../models/domain/cipher";
import { CipherView } from "../models/view/cipher.view";

import { CipherService, CLEARED_VIEWS_RECOVERY_MS } from "./cipher.service";
import { ENCRYPTED_CIPHERS } from "./key-state/ciphers.state";

const USER = "8a2c39a4-6f7e-4d4b-9a5b-1c2d3e4f5a6b" as UserId;
const ID = "00000000-0000-4000-8000-000000000001" as CipherId;
const KEYS = { userKey: {}, orgKeys: {} } as CipherDecryptionKeys;
/** Long enough for all work that is not paused, far below the recovery time. */
const SETTLE_MS = 100;

function cipherNamed(name: string): CipherData {
  return Object.assign(new CipherData(), {
    id: ID,
    name,
    type: CipherType.SecureNote,
    secureNote: { type: 0 },
    revisionDate: "2026-01-01T00:00:00.000Z",
    creationDate: "2026-01-01T00:00:00.000Z",
  });
}

function toListView(cipher: Cipher): CipherListView {
  return { id: cipher.id, name: cipher.name.encryptedString } as unknown as CipherListView;
}

function toFullView(cipher: Cipher): CipherView {
  return Object.assign(new CipherView(cipher), { name: cipher.name.encryptedString });
}

function namesOf(views: { name?: string }[] | null): string[] | null {
  return views?.map((view) => view.name!) ?? null;
}

/**
 * Races within one context, on the real state classes. `UpdateMode.OnChange` is the storage of the
 * Chrome extension, where a write of identical data emits nothing.
 */
describe.each(Object.values(UpdateMode))("CipherService races, storage emits %s", (updateMode) => {
  const encryption = mock<CipherEncryptionService>();
  const sdk = mock<CipherSdkService>();
  let stateProvider: DefaultStateProvider;
  let service: CipherService;
  let emittedListViews: (string[] | null)[];
  let emittedFullViews: (string[] | null)[];

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.resetAllMocks();
    encryption.decryptManyWithFailures.mockImplementation(async (ciphers) => [
      ciphers.map(toListView),
      [],
    ]);
    encryption.decrypt.mockImplementation(async (cipher) => toFullView(cipher));
    createService();

    // One stored item, shown by both view streams
    await store("old");
    emittedListViews = [];
    emittedFullViews = [];
    service
      .cipherListViewsIncludingRestricted$(USER)
      .subscribe((views) => emittedListViews.push(namesOf(views)));
    service.cipherViews$(USER).subscribe((views) => emittedFullViews.push(namesOf(views)));
    await settle();
    expectViewsToShow("old");
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function createService() {
    const logService = mock<LogService>();
    logService.startMeasurement.mockReturnValue(mock());
    const storage = new StorageServiceProvider(
      new FakeStorageService({}, updateMode),
      new FakeStorageService({}, updateMode),
    );
    const globalState = new DefaultGlobalStateProvider(storage, logService);
    const userState = new DefaultSingleUserStateProvider(
      storage,
      new DefaultStateEventRegistrarService(globalState, storage),
      logService,
    );
    stateProvider = new DefaultStateProvider(
      new DefaultActiveUserStateProvider({ activeUserId$: of(USER) }, userState),
      userState,
      globalState,
      new InlineDerivedStateProvider(),
    );
    const keyService = mock<KeyService>();
    keyService.cipherDecryptionKeys$.mockReturnValue(new BehaviorSubject(KEYS));

    service = new CipherService(
      keyService,
      mock(),
      mock(),
      mock(),
      { collator: null } as ConstructorParameters<typeof CipherService>[4],
      mock(),
      mock(),
      mock(),
      mock(),
      stateProvider,
      mockAccountServiceWith(USER),
      logService,
      encryption,
      sdk,
    );
  }

  async function settle() {
    await jest.advanceTimersByTimeAsync(SETTLE_MS);
  }

  /** Saves wait on a timer, so the clock has to run before they finish. */
  async function finish(action: Promise<unknown>) {
    await settle();
    await action;
  }

  async function store(name: string) {
    await stateProvider
      .getUser(USER, ENCRYPTED_CIPHERS)
      .update(() => ({ [ID]: cipherNamed(name) }));
  }

  /** Makes every decrypt of list views wait. The returned array holds a function to finish each. */
  function pauseDecrypts(): (() => void)[] {
    const finishDecrypt: (() => void)[] = [];
    encryption.decryptManyWithFailures.mockImplementation(async (ciphers) => {
      await new Promise<void>((resolve) => finishDecrypt.push(resolve));
      return [ciphers.map(toListView), []];
    });
    return finishDecrypt;
  }

  function expectViewsToShow(name: string) {
    expect(emittedListViews.at(-1)).toEqual([name]);
    expect(emittedFullViews.at(-1)).toEqual([name]);
  }

  it("shows the item after storing one that is already stored", async () => {
    await finish(service.upsert(cipherNamed("old"), USER));

    expectViewsToShow("old");
  });

  it("shows the item after replacing it with the same one", async () => {
    await finish(service.replace({ [ID]: cipherNamed("old") }, USER));

    expectViewsToShow("old");
  });

  it("shows the item after a failed server write", async () => {
    // The server rejects the delete
    sdk.deleteWithServer.mockRejectedValue(new Error("offline"));
    await expect(service.deleteWithServer(ID, USER)).rejects.toThrow("offline");
    await settle();

    expectViewsToShow("old");
  });

  it("shows the item again when nothing follows a clear", async () => {
    await service.clearCache(USER);

    await jest.advanceTimersByTimeAsync(CLEARED_VIEWS_RECOVERY_MS + SETTLE_MS);

    expectViewsToShow("old");
  });

  it("shows the newest item when an older decrypt finishes last", async () => {
    // Two versions are stored, neither is decrypted
    const finishDecrypt = pauseDecrypts();
    await store("newer");
    await settle();
    await store("newest");
    await settle();
    expect(finishDecrypt).toHaveLength(2);

    // The newest one finishes first
    finishDecrypt[1]();
    finishDecrypt[0]();
    await settle();

    // The older one was never shown
    expectViewsToShow("newest");
    expect(emittedListViews).not.toContainEqual(["newer"]);
  });

  it("shows the new item when its decrypt finishes during a clear", async () => {
    // A new item is stored, its decrypt is still running
    const finishDecrypt = pauseDecrypts();
    await store("new");
    await settle();

    // The decrypt finishes while the views are cleared
    const clearing = service.clearCache(USER);
    finishDecrypt[0]();
    await clearing;
    await settle();
    expect(emittedListViews.at(-1)).toEqual(["new"]);

    // `cipherViews$` was done before the clear, so it waits for the recovery timer
    await jest.advanceTimersByTimeAsync(CLEARED_VIEWS_RECOVERY_MS);
    expectViewsToShow("new");
  });
});
