// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import {
  defer,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  map,
  merge,
  Observable,
  ReplaySubject,
  share,
  switchMap,
  tap,
  timeout,
  timer,
} from "rxjs";
import { Jsonify } from "type-fest";

import { LogService } from "@bitwarden/logging";
import { DebugOptions, StateUpdateOptions, StorageKey } from "@bitwarden/state";
import { AbstractStorageService, ObservableStorageService } from "@bitwarden/storage-core";

import { getStoredValue, populateOptionsWithDefault } from "./util";

// The parts of a KeyDefinition this class cares about to make it work
type KeyDefinitionRequirements<T> = {
  deserializer: (jsonState: Jsonify<T>) => T | null;
  cleanupDelayMs: number;
  debug: Required<DebugOptions>;
};

/** A value read from storage, with the JSON it was read as. */
type StoredValue<T> = {
  value: T | null;
  /** Undefined when the storage does not hold JSON. */
  json?: string;
};

const NULL_JSON = "null";

export abstract class StateBase<T, KeyDef extends KeyDefinitionRequirements<T>> {
  private updatePromise: Promise<T>;

  readonly state$: Observable<T | null>;

  constructor(
    protected readonly key: StorageKey,
    protected readonly storageService: AbstractStorageService & ObservableStorageService,
    protected readonly keyDefinition: KeyDef,
    protected readonly logService: LogService,
  ) {
    const storageUpdate$ = storageService.updates$.pipe(
      filter((storageUpdate) => storageUpdate.key === key),
      switchMap(async (storageUpdate): Promise<StoredValue<T>> => {
        if (storageUpdate.updateType === "remove") {
          return { value: null, json: NULL_JSON };
        }

        return await this.readStored();
      }),
    );

    // Drops saves that leave the value unchanged. Chrome and Safari do not report them, other
    // storages do. Compares with the last emitted value, not the previously stored one: another
    // context (e.g. a second web tab) can change storage without an update reaching this one.
    let state$ = merge(
      defer(() => this.readStored()),
      storageUpdate$,
    ).pipe(
      distinctUntilChanged((a, b) => a.json !== undefined && a.json === b.json),
      map((stored) => stored.value),
    );

    if (keyDefinition.debug.enableRetrievalLogging) {
      state$ = state$.pipe(
        tap({
          next: (v) => {
            this.logService.info(
              `Retrieving '${key}' from storage, value is ${v == null ? "null" : "non-null"}`,
            );
          },
        }),
      );
    }

    // If 0 cleanup is chosen, treat this as absolutely no cache
    if (keyDefinition.cleanupDelayMs !== 0) {
      state$ = state$.pipe(
        share({
          connector: () => new ReplaySubject(1),
          resetOnRefCountZero: () => timer(keyDefinition.cleanupDelayMs),
        }),
      );
    }

    this.state$ = state$;
  }

  async update<TCombine>(
    configureState: (state: T | null, dependency: TCombine) => T | null,
    options: Partial<StateUpdateOptions<T, TCombine>> = {},
  ): Promise<T | null> {
    const normalizedOptions = populateOptionsWithDefault(options);
    if (this.updatePromise != null) {
      await this.updatePromise;
    }

    try {
      this.updatePromise = this.internalUpdate(configureState, normalizedOptions);
      return await this.updatePromise;
    } finally {
      this.updatePromise = null;
    }
  }

  private async internalUpdate<TCombine>(
    configureState: (state: T | null, dependency: TCombine) => T | null,
    options: StateUpdateOptions<T, TCombine>,
  ): Promise<T | null> {
    const currentState = await this.getStateForUpdate();
    const combinedDependencies =
      options.combineLatestWith != null
        ? await firstValueFrom(options.combineLatestWith.pipe(timeout(options.msTimeout)))
        : null;

    if (!options.shouldUpdate(currentState, combinedDependencies)) {
      return currentState;
    }

    const newState = configureState(currentState, combinedDependencies);
    await this.doStorageSave(newState, currentState);
    return newState;
  }

  protected async doStorageSave(newState: T | null, oldState: T) {
    if (this.keyDefinition.debug.enableUpdateLogging) {
      this.logService.info(
        `Updating '${this.key}' from ${oldState == null ? "null" : "non-null"} to ${newState == null ? "null" : "non-null"}`,
      );
    }
    await this.storageService.save(this.key, newState);
  }

  /** Reads the stored value and its JSON. */
  private async readStored(): Promise<StoredValue<T>> {
    if (!this.storageService.valuesRequireDeserialization) {
      return { value: (await this.storageService.get<T>(this.key)) ?? null };
    }

    const stored = await this.storageService.get<Jsonify<T>>(this.key);
    // Serialize first: storage can return its own object, which an update may mutate in place.
    const json = JSON.stringify(stored ?? null);

    return { value: this.keyDefinition.deserializer(stored), json };
  }

  /** For use in update methods, does not wait for update to complete before yielding state.
   * The expectation is that that await is already done
   */
  private async getStateForUpdate() {
    return await getStoredValue(this.key, this.storageService, this.keyDefinition.deserializer);
  }
}
