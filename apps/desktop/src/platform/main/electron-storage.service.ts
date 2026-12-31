// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { ipcMain } from "electron";
import { Subject } from "rxjs";

import {
  AbstractStorageService,
  StorageUpdate,
} from "@bitwarden/common/platform/abstractions/storage.service";

import { StorageBackend } from "./storage/storage-backend";

interface BaseOptions<T extends string> {
  action: T;
  key: string;
}

interface SaveOptions extends BaseOptions<"save"> {
  obj: unknown;
}

type Options = BaseOptions<"get"> | BaseOptions<"has"> | SaveOptions | BaseOptions<"remove">;

export class ElectronStorageService implements AbstractStorageService {
  private updatesSubject = new Subject<StorageUpdate>();
  updates$;
  private mainUpdatesSubject = new Subject<StorageUpdate>();
  /** The part of `updates$` the main process wrote itself. A renderer emits its own writes. */
  mainUpdates$ = this.mainUpdatesSubject.asObservable();

  constructor(private backend: StorageBackend) {
    this.updates$ = this.updatesSubject.asObservable();

    ipcMain.handle("storageService", (event, options: Options) => {
      switch (options.action) {
        case "get":
          return this.get(options.key);
        case "has":
          return this.has(options.key);
        case "save":
          this.write(options.key, options.obj);
          return;
        case "remove":
          this.delete(options.key);
          return;
      }
    });
  }

  get valuesRequireDeserialization(): boolean {
    return true;
  }

  dispose(): void {
    this.backend.flush();
  }

  get<T>(key: string): Promise<T> {
    const val = this.backend.read()[key] as T;
    return Promise.resolve(val != null ? val : null);
  }

  has(key: string): Promise<boolean> {
    const val = this.backend.read()[key];
    return Promise.resolve(val != null);
  }

  save(key: string, obj: unknown): Promise<void> {
    this.mainUpdatesSubject.next(this.write(key, obj));
    return Promise.resolve();
  }

  remove(key: string): Promise<void> {
    this.mainUpdatesSubject.next(this.delete(key));
    return Promise.resolve();
  }

  private write(key: string, obj: unknown): StorageUpdate {
    if (obj == null) {
      return this.delete(key);
    }

    if (obj instanceof Set) {
      obj = Array.from(obj);
    }

    this.backend.update((store) => ({ ...store, [key]: obj }));
    return this.emit({ key, updateType: "save" });
  }

  private delete(key: string): StorageUpdate {
    this.backend.update((store) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { [key]: _, ...rest } = store;
      return rest;
    });
    return this.emit({ key, updateType: "remove" });
  }

  private emit(update: StorageUpdate): StorageUpdate {
    this.updatesSubject.next(update);
    return update;
  }
}
