import { Observable, Subject } from "rxjs";

import {
  AbstractStorageService,
  StorageUpdate,
} from "@bitwarden/common/platform/abstractions/storage.service";

export class ElectronRendererStorageService implements AbstractStorageService {
  private updatesSubject = new Subject<StorageUpdate>();

  get valuesRequireDeserialization(): boolean {
    return true;
  }
  /** Writes of this renderer and of the main process. */
  updates$: Observable<StorageUpdate>;

  constructor() {
    this.updates$ = this.updatesSubject.asObservable();
    ipc.platform.storage.onMainUpdate((update) => this.updatesSubject.next(update));
  }

  get<T>(key: string): Promise<T> {
    return ipc.platform.storage.get(key);
  }

  has(key: string): Promise<boolean> {
    return ipc.platform.storage.has(key);
  }

  async save<T>(key: string, obj: T): Promise<void> {
    if (obj == null) {
      return this.remove(key);
    }

    await ipc.platform.storage.save(key, obj);
    this.updatesSubject.next({ key, updateType: "save" });
  }

  async remove(key: string): Promise<void> {
    await ipc.platform.storage.remove(key);
    this.updatesSubject.next({ key, updateType: "remove" });
  }
}
