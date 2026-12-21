import { mock } from "jest-mock-extended";
import { Observable, of } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { CipherDecryptionKeys, KeyService } from "@bitwarden/key-management";
import { LogService, Measurement } from "@bitwarden/logging";
import { StateEventRegistrarService } from "@bitwarden/state";
import {
  DefaultActiveUserStateProvider,
  DefaultGlobalStateProvider,
  DefaultSingleUserStateProvider,
  DefaultStateProvider,
  InlineDerivedStateProvider,
} from "@bitwarden/state-internal";
import { SerializedMemoryStorageService, StorageServiceProvider } from "@bitwarden/storage-core";

import { RepositoryRecord } from "../../platform/services/sdk/client-managed-state";
import { CipherId, CollectionId, OrganizationId, UserId } from "../../types/guid";
import { CipherEncryptionService } from "../abstractions/cipher-encryption.service";
import { CipherSdkService } from "../abstractions/cipher-sdk.service";
import { CipherData } from "../models/data/cipher.data";
import { CipherRecordMapper } from "../models/domain/cipher-sdk-mapper";
import { CipherView } from "../models/view/cipher.view";

import { CipherService } from "./cipher.service";
import { ENCRYPTED_CIPHERS } from "./key-state/ciphers.state";

const userId = "00000000-0000-4000-8000-000000000001" as UserId;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** CipherService on real state providers over the web vault's memory storage. */
function setup() {
  const logService = mock<LogService>({ startMeasurement: () => mock<Measurement>() });
  const storage = new StorageServiceProvider(
    new SerializedMemoryStorageService(),
    new SerializedMemoryStorageService(),
  );
  const singleUser = new DefaultSingleUserStateProvider(
    storage,
    mock<StateEventRegistrarService>(),
    logService,
  );
  const stateProvider = new DefaultStateProvider(
    new DefaultActiveUserStateProvider({ activeUserId$: of(userId) }, singleUser),
    singleUser,
    new DefaultGlobalStateProvider(storage, logService),
    new InlineDerivedStateProvider(),
  );

  const keyService = mock<KeyService>();
  keyService.cipherDecryptionKeys$.mockReturnValue(
    of({ userKey: {}, orgKeys: {} } as unknown as CipherDecryptionKeys),
  );
  const cipherEncryptionService = mock<CipherEncryptionService>();
  cipherEncryptionService.decryptManyWithFailures.mockImplementation(async (ciphers) => [
    ciphers.map((c) => ({ id: c.id, name: "decrypted" }) as any),
    [],
  ]);
  const cipherSdkService = mock<CipherSdkService>();

  const cipherService = new CipherService(
    keyService,
    mock(),
    mock(),
    mock(),
    mock(),
    mock(),
    mock(),
    mock(),
    mock(),
    stateProvider,
    mock(),
    logService,
    cipherEncryptionService,
    cipherSdkService,
  );
  jest
    .spyOn(cipherService as any, "decrypt")
    .mockImplementation(async (c: any) => Object.assign(new CipherView(), { id: c.id }));

  return { cipherService, cipherSdkService, stateProvider };
}

function track<T>(source$: Observable<T>): T[] {
  const values: T[] = [];
  source$.subscribe((v) => values.push(v));
  return values;
}

describe("CipherService on storage that reports unchanged writes", () => {
  it.each(["cipherViews$", "cipherListViews$"] as const)(
    "%s settles on an empty list after an empty vault syncs again",
    async (stream) => {
      const { cipherService } = setup();
      await cipherService.replace({}, userId);
      const views = track<any>(cipherService[stream](userId));
      await settle();
      expect(views.at(-1)).toEqual([]);

      await cipherService.replace({}, userId);
      await settle();

      expect(views).toContain(null); // the second sync cleared the views
      expect(views.at(-1)).toEqual([]);
    },
  );

  it.each([
    ["cipherViews$", false],
    ["cipherListViews$", false],
    ["cipherViews$", true],
    ["cipherListViews$", true],
  ] as const)("%s settles after clear + replace, empty vault: %s", async (stream, empty) => {
    const { cipherService } = setup();
    const held = Object.assign(new CipherData(), { id: "a", type: 1 });
    const record = () => (empty ? {} : { a: held });
    await cipherService.replace(record(), userId);
    const views = track<any>(cipherService[stream](userId));
    await settle();
    for (let i = 0; i < 2; i++) {
      await cipherService.clear(userId);
      await cipherService.replace(record(), userId);
      await settle();
      expect(views.at(-1)).toHaveLength(empty ? 0 : 1);
    }
  });

  it.each(["cipherViews$", "cipherListViews$"] as const)(
    "%s decrypts again after a bulk collection update of ciphers the user does not hold",
    async (stream) => {
      const { cipherService, cipherSdkService, stateProvider } = setup();
      const held = new CipherData();
      held.id = "00000000-0000-4000-8000-0000000000a1";
      held.type = 1;
      held.revisionDate = held.creationDate = "2024-01-01T00:00:00.000Z";
      await stateProvider.setUserState(ENCRYPTED_CIPHERS, { [held.id as CipherId]: held }, userId);
      // The SDK's bulk_update_collections skips ids missing from the repository, then calls
      // set_bulk with the rest: here none.
      const repository = new RepositoryRecord(
        userId,
        stateProvider,
        new CipherRecordMapper(),
        true,
      );
      cipherSdkService.bulkUpdateCollectionsWithServer.mockImplementation(() =>
        repository.setBulk([]),
      );
      const views = track<any>(cipherService[stream](userId));
      await settle();
      expect(views.at(-1)).toHaveLength(1);

      await cipherService.bulkUpdateCollectionsWithServer(
        "00000000-0000-4000-8000-0000000000b1" as OrganizationId,
        userId,
        ["00000000-0000-4000-8000-0000000000a2" as CipherId],
        ["00000000-0000-4000-8000-0000000000c1" as CollectionId],
      );
      await settle();

      expect(views).toContain(null); // the write cleared the views
      expect(views.at(-1)).toHaveLength(1);
    },
  );
});
