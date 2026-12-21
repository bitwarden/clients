import { mock } from "jest-mock-extended";
import { of, throwError } from "rxjs";

import { CollectionData } from "@bitwarden/common/admin-console/models/collections";
import { CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { KeyService } from "@bitwarden/key-management";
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

import { CollectionEncryptionService } from "../abstractions/collection-encryption.service";

import { DefaultCollectionService } from "./default-collection.service";

const userId = "00000000-0000-4000-8000-000000000001" as UserId;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("DefaultCollectionService on storage that reports unchanged writes", () => {
  it("retries a failed decryption on the next sync", async () => {
    const log = mock<LogService>({ startMeasurement: () => mock<Measurement>() });
    const storage = new StorageServiceProvider(
      new SerializedMemoryStorageService(),
      new SerializedMemoryStorageService(),
    );
    const singleUser = new DefaultSingleUserStateProvider(
      storage,
      mock<StateEventRegistrarService>(),
      log,
    );
    const state = new DefaultStateProvider(
      new DefaultActiveUserStateProvider({ activeUserId$: of(userId) }, singleUser),
      singleUser,
      new DefaultGlobalStateProvider(storage, log),
      new InlineDerivedStateProvider(),
    );
    const keyService = mock<KeyService>();
    keyService.orgKeys$.mockReturnValue(of({}));
    const encryption = mock<CollectionEncryptionService>();
    encryption.decryptMany.mockReturnValueOnce(throwError(() => new Error("transient")));
    encryption.decryptMany.mockImplementation((all) =>
      of((all ?? []).map((c) => ({ id: c.id, name: "decrypted" }) as any)),
    );
    const service = new DefaultCollectionService(
      keyService,
      mock(),
      mock(),
      state,
      encryption,
      log,
    );
    const data = {
      ["c1" as CollectionId]: Object.assign(new CollectionData({} as any), {
        id: "c1" as CollectionId,
        organizationId: "o1" as OrganizationId,
        name: "enc",
      }),
    };
    await service.replace(data, userId);
    const emissions: any[] = [];
    service.decryptedCollections$(userId).subscribe((c) => emissions.push(c));
    await settle();
    expect(emissions).toEqual([[]]); // the first decryption failed

    await service.replace(data, userId);
    await settle();

    expect(emissions.at(-1)).toHaveLength(1);
  });
});
