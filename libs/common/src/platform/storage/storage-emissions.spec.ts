/**
 * need to update test environment so structuredClone works appropriately
 * @jest-environment ../shared/test.environment.ts
 */
import { NEVER } from "rxjs";

import { MemoryStorageService, SerializedMemoryStorageService } from "@bitwarden/storage-core";
import {
  FakeStorageService,
  itFollowsEmissionSpec,
  recordEmissions,
} from "@bitwarden/storage-test-utils";

import { PrimarySecondaryStorageService } from "./primary-secondary-storage.service";
import { WindowStorageService } from "./window-storage.service";

/** Stores values but never emits. */
class SilentStorageService extends SerializedMemoryStorageService {
  override get updates$() {
    return NEVER;
  }
}

describe("shared storage emissions", () => {
  itFollowsEmissionSpec("MemoryStorageService", () => new MemoryStorageService());
  itFollowsEmissionSpec(
    "SerializedMemoryStorageService",
    () => new SerializedMemoryStorageService(),
  );
  itFollowsEmissionSpec(
    "WindowStorageService",
    () => new WindowStorageService(window.localStorage),
  );
  itFollowsEmissionSpec(
    "PrimarySecondaryStorageService",
    () =>
      new PrimarySecondaryStorageService(
        new SerializedMemoryStorageService(),
        new SilentStorageService(),
      ),
  );
  itFollowsEmissionSpec("FakeStorageService", () => new FakeStorageService());

  it("PrimarySecondaryStorageService ignores emissions of its secondary", async () => {
    const service = new PrimarySecondaryStorageService(
      new SilentStorageService(),
      new SerializedMemoryStorageService(),
    );

    expect((await recordEmissions(service)).changedSave).toEqual([]);
  });
});
