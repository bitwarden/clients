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
/** Long enough for all work that is not held, far below the recovery time. */
const SETTLE_MS = 100;

const cipher = (name: string) =>
  Object.assign(new CipherData(), {
    id: ID,
    name,
    type: CipherType.SecureNote,
    secureNote: { type: 0 },
    revisionDate: "2026-01-01T00:00:00.000Z",
    creationDate: "2026-01-01T00:00:00.000Z",
  });

const listView = (c: Cipher) =>
  ({ id: c.id, name: c.name.encryptedString }) as unknown as CipherListView;

/**
 * Races within one context, on the real state classes. `UpdateMode.OnChange` is the storage of the
 * Chrome extension, where a write of identical data emits nothing.
 */
describe.each(Object.values(UpdateMode))("CipherService races, storage emits %s", (updateMode) => {
  const encryption = mock<CipherEncryptionService>();
  const sdk = mock<CipherSdkService>();
  let stateProvider: DefaultStateProvider;
  let service: CipherService;
  let lists: (string[] | null)[];
  let fulls: (string[] | null)[];

  const settle = () => jest.advanceTimersByTimeAsync(SETTLE_MS);
  /** Saves wait on a timer, so the clock has to run before they finish. */
  const finish = async (work: Promise<unknown>) => {
    await settle();
    await work;
  };
  const store = (name: string) =>
    stateProvider.getUser(USER, ENCRYPTED_CIPHERS).update(() => ({ [ID]: cipher(name) }));
  const expectShown = (name: string) => {
    expect(lists.at(-1)).toEqual([name]);
    expect(fulls.at(-1)).toEqual([name]);
  };

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.resetAllMocks();
    encryption.decryptManyWithFailures.mockImplementation(async (ciphers) => [
      ciphers.map((c) => listView(c)),
      [],
    ]);
    encryption.decrypt.mockImplementation(async (c) =>
      Object.assign(new CipherView(c), { name: c.name.encryptedString }),
    );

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

    await store("old");
    lists = [];
    fulls = [];
    service
      .cipherListViewsIncludingRestricted$(USER)
      .subscribe((views) => lists.push(views?.map((v) => v.name) ?? null));
    service.cipherViews$(USER).subscribe((views) => fulls.push(views?.map((v) => v.name) ?? null));
    await settle();
    expectShown("old");
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows the views after an identical upsert", async () => {
    await finish(service.upsert(cipher("old"), USER));

    expectShown("old");
  });

  it("shows the views after an identical replace", async () => {
    await finish(service.replace({ [ID]: cipher("old") }, USER));

    expectShown("old");
  });

  it("shows the views after a failed server write", async () => {
    sdk.deleteWithServer.mockRejectedValue(new Error("offline"));
    await expect(service.deleteWithServer(ID, USER)).rejects.toThrow("offline");
    await settle();

    expectShown("old");
  });

  it("shows the views after a clear without a write", async () => {
    await service.clearCache(USER);
    await jest.advanceTimersByTimeAsync(CLEARED_VIEWS_RECOVERY_MS + SETTLE_MS);

    expectShown("old");
  });

  it("shows the newest data when an older decrypt finishes last", async () => {
    const resolvers: (() => void)[] = [];
    encryption.decryptManyWithFailures.mockImplementation(async (ciphers) => {
      await new Promise<void>((resolve) => resolvers.push(resolve));
      return [ciphers.map((c) => listView(c)), []];
    });
    await store("newer");
    await settle();
    await store("newest");
    await settle();
    expect(resolvers).toHaveLength(2);
    resolvers.reverse().forEach((resolve) => resolve());
    await settle();

    expectShown("newest");
    expect(lists).not.toContainEqual(["newer"]);
  });

  it("shows the views when a decrypt finishes while the views are cleared", async () => {
    let finishDecrypt = () => {};
    encryption.decryptManyWithFailures.mockImplementationOnce(async (ciphers) => {
      await new Promise<void>((resolve) => (finishDecrypt = resolve));
      return [ciphers.map((c) => listView(c)), []];
    });
    await store("new");
    await settle();
    const clearing = service.clearCache(USER);
    finishDecrypt();
    await clearing;
    await settle();
    expect(lists.at(-1)).toEqual(["new"]);

    // `cipherViews$` was done before the clear, so it waits for the recovery timer.
    await jest.advanceTimersByTimeAsync(CLEARED_VIEWS_RECOVERY_MS);
    expectShown("new");
  });
});
