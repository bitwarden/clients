// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import * as fs from "fs";
import * as path from "path";

import * as lowdb from "lowdb";
import * as FileSync from "lowdb/adapters/FileSync";
import * as lock from "proper-lockfile";
import { Subject } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  AbstractStorageService,
  StorageUpdate,
} from "@bitwarden/common/platform/abstractions/storage.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { NodeUtils } from "@bitwarden/node/node-utils";

/** How long to wait for a lock another process holds: 50 attempts, backing off 100 to 250 ms. */
const retries = {
  retries: 50,
  minTimeout: 100,
  maxTimeout: 250,
  factor: 2,
};

/**
 * Deep copy of plain JSON data, which is all the storage holds: values come from parsing data.json
 * or are stored as their JSON round-trip. ~4x faster than structuredClone on a large vault's
 * ciphers, which a command reads at least once.
 */
function copyJson(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(copyJson);
  }

  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    copy[key] = copyJson((value as Record<string, unknown>)[key]);
  }
  return copy;
}

export class LowdbStorageService implements AbstractStorageService {
  protected dataFilePath: string;
  private db: lowdb.LowdbSync<any>;
  private defaults: any;
  private ready = false;
  /** Identity of data.json when this process last read or wrote it, see `readForNoCache`. */
  private fileVersion: string | null = null;
  private updatesSubject = new Subject<StorageUpdate>();
  updates$;

  constructor(
    protected logService: LogService,
    defaults?: any,
    private dir?: string,
    private allowCache = false,
    private requireLock = false,
  ) {
    this.defaults = defaults;
    this.updates$ = this.updatesSubject.asObservable();
  }

  async init() {
    if (this.ready) {
      return;
    }

    this.logService.info("Initializing lowdb storage service.");
    let adapter: lowdb.AdapterSync<any>;
    if (Utils.isNode && this.dir != null) {
      if (!fs.existsSync(this.dir)) {
        this.logService.warning(`Could not find dir, "${this.dir}"; creating it instead.`);
        NodeUtils.mkdirpSync(this.dir, "700");
        this.logService.info(`Created dir "${this.dir}".`);
      }
      this.dataFilePath = path.join(this.dir, "data.json");
      if (!fs.existsSync(this.dataFilePath)) {
        this.logService.warning(
          `Could not find data file, "${this.dataFilePath}"; creating it instead.`,
        );
        fs.writeFileSync(this.dataFilePath, "", { mode: 0o600 });
        fs.chmodSync(this.dataFilePath, 0o600);
        this.logService.info(`Created data file "${this.dataFilePath}" with chmod 600.`);
      } else {
        this.logService.info(`db file "${this.dataFilePath} already exists"; using existing db`);
      }
      await this.lockDbFile(() => {
        adapter = new FileSync(this.dataFilePath);
      });
    }
    try {
      this.logService.info("Attempting to create lowdb storage adapter.");
      // Stat before reading: init reads outside the lock, so a concurrent write may land in between.
      // This order makes that cost one extra re-read, instead of caching stale contents as current.
      const version = this.currentFileVersion();
      this.db = lowdb(adapter);
      this.fileVersion = version;
      this.logService.info("Successfully created lowdb storage adapter.");
    } catch (e) {
      if (e instanceof SyntaxError) {
        this.logService.warning(
          `Error creating lowdb storage adapter, "${e.message}"; emptying data file.`,
        );
        if (fs.existsSync(this.dataFilePath)) {
          const backupPath = this.dataFilePath + ".bak";
          this.logService.warning(`Writing backup of data file to ${backupPath}`);
          await fs.copyFile(this.dataFilePath, backupPath, () => {
            this.logService.warning(
              `Error while creating data file backup, "${e.message}". No backup may have been created.`,
            );
          });
        }
        adapter.write({});
        this.db = lowdb(adapter);
      } else {
        this.logService.error(`Error creating lowdb storage adapter, "${e.message}".`);
        throw e;
      }
    }

    if (this.defaults != null) {
      // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
      // eslint-disable-next-line @typescript-eslint/no-floating-promises
      this.lockDbFile(() => {
        this.logService.info("Writing defaults.");
        this.readForNoCache();
        this.db.defaults(this.defaults).write();
        this.fileVersion = this.currentFileVersion();
        this.logService.info("Successfully wrote defaults to db.");
      });
    }

    this.ready = true;
  }

  get valuesRequireDeserialization(): boolean {
    return true;
  }

  async get<T>(key: string): Promise<T> {
    await this.waitForReady();
    return this.lockDbFile(() => {
      this.readForNoCache();
      const val = this.db.get(key).value();
      this.logService.debug(`Successfully read ${key} from db`);
      if (val == null) {
        return null;
      }
      // A copy, as a fresh read used to return: the cached state must not change if a caller
      // mutates the value.
      return copyJson(val) as T;
    });
  }

  has(key: string): Promise<boolean> {
    return this.get(key).then((v) => v != null);
  }

  async save(key: string, obj: any): Promise<void> {
    if (obj == null) {
      return this.remove(key);
    }

    await this.waitForReady();
    return this.lockDbFile(() => {
      this.readForNoCache();
      // Writing rewrites the whole file (megabytes for a large vault); skip it when the stored
      // JSON would not change.
      const json = JSON.stringify(obj);
      if (JSON.stringify(this.db.get(key).value()) !== json) {
        // Hold what the file holds, as a re-read would: plain JSON, not the caller's object.
        // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
        // eslint-disable-next-line @typescript-eslint/no-floating-promises
        this.db.set(key, json === undefined ? obj : JSON.parse(json)).write();
        this.fileVersion = this.currentFileVersion();
      }
      this.updatesSubject.next({ key, updateType: "save" });
      this.logService.debug(`Successfully wrote ${key} to db`);
      return;
    });
  }

  async remove(key: string): Promise<void> {
    await this.waitForReady();
    return this.lockDbFile(() => {
      this.readForNoCache();
      // Skip rewriting the file when there is nothing to remove, like save does.
      if (this.db.has(key).value()) {
        // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
        // eslint-disable-next-line @typescript-eslint/no-floating-promises
        this.db.unset(key).write();
        this.fileVersion = this.currentFileVersion();
      }
      this.updatesSubject.next({ key, updateType: "remove" });
      this.logService.debug(`Successfully removed ${key} from db`);
      return;
    });
  }

  protected async lockDbFile<T>(action: () => T): Promise<T> {
    if (!this.requireLock || Utils.isNullOrWhitespace(this.dataFilePath)) {
      return action();
    }

    this.logService.info("acquiring db file lock");
    for (let attempt = 0; ; attempt++) {
      // Lock, act and release in one synchronous step: no other access of this process can run
      // while the lock is held, so it never waits for itself. Only another process makes it wait.
      const release = this.tryLockDbFile();
      if (release != null) {
        try {
          return action();
        } finally {
          release();
        }
      }

      if (attempt >= retries.retries) {
        throw new Error("Could not acquire the db file lock");
      }
      await Utils.delay(
        Math.min(retries.minTimeout * retries.factor ** attempt, retries.maxTimeout),
      );
    }
  }

  /** The lock's release function, or null while another process holds the lock. */
  private tryLockDbFile(): (() => void) | null {
    try {
      return lock.lockSync(this.dataFilePath);
    } catch (e) {
      if (e.code === "ELOCKED") {
        return null;
      }
      throw e;
    }
  }

  /**
   * Re-reads data.json unless this process already holds its current contents.
   *
   * A command reads storage dozens of times, and each read parses the whole file (tens of ms for a
   * large vault). The file only needs re-reading when another process changed it since this one
   * last read or wrote it, which its inode, size, mtime and ctime reveal.
   */
  private readForNoCache() {
    if (this.allowCache) {
      return;
    }

    const version = this.currentFileVersion();
    if (version != null && version === this.fileVersion) {
      return;
    }

    this.db.read();
    this.fileVersion = version;
  }

  /** Identity of data.json's current contents, or null when there is no file to check. */
  private currentFileVersion(): string | null {
    if (Utils.isNullOrWhitespace(this.dataFilePath)) {
      return null;
    }

    try {
      const stat = fs.statSync(this.dataFilePath, { bigint: true });
      return `${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
    } catch {
      return null;
    }
  }

  private async waitForReady() {
    if (!this.ready) {
      await this.init();
    }
  }
}
