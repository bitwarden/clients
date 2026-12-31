import {
  AbstractStorageService,
  ObservableStorageService,
  StorageUpdateType,
} from "@bitwarden/storage-core";

import type { EmissionProfile } from "./emission-contract";

const KEY = "emission-probe";

/** Lets queued tasks run, enough for services that emit in this process. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * Runs each kind of write against `service` and returns the emissions of its `updates$`.
 *
 * @param settle Waits until the emissions of a write have arrived.
 */
export async function recordEmissions(
  service: AbstractStorageService & ObservableStorageService,
  settle: () => Promise<void> = nextTask,
): Promise<EmissionProfile> {
  let emissions: StorageUpdateType[] = [];
  const subscription = service.updates$.subscribe(({ key, updateType }) => {
    if (key === KEY) {
      emissions.push(updateType);
    }
  });

  const record = async (write: () => Promise<void>) => {
    emissions = [];
    await write();
    await settle();
    return emissions;
  };

  try {
    const firstSave = await record(() => service.save(KEY, { a: 1, b: 2 }));
    const identicalSave = await record(() => service.save(KEY, { a: 1, b: 2 }));
    const reorderedSave = await record(() => service.save(KEY, { b: 2, a: 1 }));
    const changedSave = await record(() => service.save(KEY, { a: 3 }));
    const nullSave = await record(() => service.save(KEY, null));

    await record(() => service.save(KEY, { a: 1 }));
    const existingRemove = await record(() => service.remove(KEY));
    const absentRemove = await record(() => service.remove(KEY));

    return {
      firstSave,
      identicalSave,
      reorderedSave,
      changedSave,
      nullSave,
      existingRemove,
      absentRemove,
    };
  } finally {
    subscription.unsubscribe();
  }
}
