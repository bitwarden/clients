/**
 * need to update test environment so trackEmissions works appropriately
 * @jest-environment ../shared/test.environment.ts
 */

import { mock } from "jest-mock-extended";

import { awaitAsync, trackEmissions } from "@bitwarden/core-test-utils";
import { LogService } from "@bitwarden/logging";
import { KeyDefinition, StateDefinition } from "@bitwarden/state";
import { SerializedMemoryStorageService } from "@bitwarden/storage-core";
import { FakeStorageService } from "@bitwarden/storage-test-utils";

import { DefaultGlobalState } from "./default-global-state";
import { globalKeyBuilder } from "./util";

type TestState = { items: string[] };

const keyDefinition = new KeyDefinition<TestState>(new StateDefinition("fake", "disk"), "fake", {
  deserializer: (state) => state,
});
const storageKey = globalKeyBuilder(keyDefinition);

const VALUE_A: TestState = { items: ["a"] };
const VALUE_B: TestState = { items: ["b"] };

describe("StateBase state$", () => {
  const logService = mock<LogService>();

  describe("with serialized storage", () => {
    let storage: SerializedMemoryStorageService;
    let state: DefaultGlobalState<TestState>;

    beforeEach(() => {
      storage = new SerializedMemoryStorageService();
      state = new DefaultGlobalState(keyDefinition, storage, logService);
    });

    it("does not emit when the same value is saved again", async () => {
      await storage.save(storageKey, VALUE_A);
      const emissions = trackEmissions(state.state$);
      await awaitAsync();

      await state.update(() => ({ items: ["a"] }));
      await awaitAsync();

      expect(emissions).toEqual([VALUE_A]);
    });

    it("does not emit when a missing value is removed", async () => {
      const emissions = trackEmissions(state.state$);
      await awaitAsync();

      await state.update(() => null);
      await awaitAsync();

      expect(emissions).toEqual([null]);
    });

    it("emits every change, including back to an earlier value", async () => {
      const emissions = trackEmissions(state.state$);
      await awaitAsync();

      for (const value of [VALUE_A, VALUE_B, null, VALUE_A]) {
        await state.update(() => value);
        await awaitAsync();
      }

      expect(emissions).toEqual([null, VALUE_A, VALUE_B, null, VALUE_A]);
    });
  });

  describe("with storage that returns its own object", () => {
    let storage: FakeStorageService;
    let state: DefaultGlobalState<TestState>;

    beforeEach(() => {
      storage = new FakeStorageService();
      storage.internalUpdateValuesRequireDeserialization(true);
      state = new DefaultGlobalState(keyDefinition, storage, logService);
    });

    it("emits when an update mutates the current value in place", async () => {
      await storage.save(storageKey, { items: ["a"] });
      const emissions = trackEmissions(state.state$);
      await awaitAsync();

      await state.update((current) => {
        current!.items.push("b");
        return current;
      });
      await awaitAsync();

      expect(emissions).toHaveLength(2);
    });

    it("emits a value another context wrote without notifying this one", async () => {
      await storage.save(storageKey, VALUE_A);
      const emissions = trackEmissions(state.state$);
      await awaitAsync();

      // Another web tab writes localStorage: no update reaches this context.
      storage.internalUpdateStore({ [storageKey]: VALUE_B });
      await state.update(() => VALUE_B);
      await awaitAsync();

      expect(emissions).toEqual([VALUE_A, VALUE_B]);
    });
  });

  it("emits every save when storage does not serialize", async () => {
    const storage = new FakeStorageService();
    const state = new DefaultGlobalState(keyDefinition, storage, logService);
    await storage.save(storageKey, VALUE_A);
    const emissions = trackEmissions(state.state$);
    await awaitAsync();

    await state.update(() => VALUE_A);
    await awaitAsync();

    expect(emissions).toEqual([VALUE_A, VALUE_A]);
  });
});
