import type { StorageUpdateType } from "@bitwarden/storage-core";

/** The `updates$` emissions each write caused, in order. An empty list means no emission. */
export type EmissionProfile = {
  /** Save to an absent key. */
  firstSave: StorageUpdateType[];
  /** Save an equal value again. */
  identicalSave: StorageUpdateType[];
  /** Save an equal value with its properties in another order. */
  reorderedSave: StorageUpdateType[];
  /** Save a different value. */
  changedSave: StorageUpdateType[];
  /** Save `null` over a value. */
  nullSave: StorageUpdateType[];
  /** Remove a stored key. */
  existingRemove: StorageUpdateType[];
  /** Remove an absent key. */
  absentRemove: StorageUpdateType[];
};

/**
 * What `updates$` of every storage layer must emit: one update per write, whether or not the
 * write changes the stored value. Saving `null` is a remove.
 */
export const EMISSION_SPEC: Readonly<EmissionProfile> = Object.freeze({
  firstSave: ["save"],
  identicalSave: ["save"],
  reorderedSave: ["save"],
  changedSave: ["save"],
  nullSave: ["remove"],
  existingRemove: ["remove"],
  absentRemove: ["remove"],
});

export type EmissionBehavior = keyof EmissionProfile;

type DefineTest = (title: string, body: () => Promise<void>) => void;

/** The parts of a test framework the contract needs, so Jest and Playwright share it. */
export type ContractRunner = {
  test: DefineTest;
  /** Defines a test that must fail, and is reported as an error once it passes. */
  knownFailure: DefineTest;
  expectEqual: (actual: unknown, expected: unknown) => void;
};

export type StorageLayer = {
  name: string;
  /** Runs `recordEmissions` against a new instance of the layer. */
  record: () => Promise<EmissionProfile>;
  /** Behaviors that do not follow {@link EMISSION_SPEC} yet. Remove an entry once it does. */
  knownFailures?: EmissionBehavior[];
};

/** Defines one test per behavior of {@link EMISSION_SPEC} for `layer`. */
export function testEmissionContract(runner: ContractRunner, layer: StorageLayer) {
  const { name, record, knownFailures = [] } = layer;

  let recording: Promise<EmissionProfile> | undefined;
  const profile = () => (recording ??= record());

  // A known failure also "fails" when recording throws. This test reports that case.
  runner.test(`${name}: records emissions`, async () => {
    runner.expectEqual(Object.keys(await profile()), Object.keys(EMISSION_SPEC));
  });

  for (const behavior of Object.keys(EMISSION_SPEC) as EmissionBehavior[]) {
    const define = knownFailures.includes(behavior) ? runner.knownFailure : runner.test;

    define(`${name}: ${behavior} emits [${EMISSION_SPEC[behavior]}]`, async () => {
      runner.expectEqual((await profile())[behavior], EMISSION_SPEC[behavior]);
    });
  }
}
