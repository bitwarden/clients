import { AbstractStorageService, ObservableStorageService } from "@bitwarden/storage-core";

import { ContractRunner, EmissionBehavior, testEmissionContract } from "./emission-contract";
import { recordEmissions } from "./record-emissions";

type ObservableStorage = AbstractStorageService & ObservableStorageService;

const jestRunner: ContractRunner = {
  test: (title, body) => it(title, body),
  knownFailure: (title, body) => it.failing(title, body),
  expectEqual: (actual, expected) => expect(actual).toEqual(expected),
};

/** Defines the emission contract tests in Jest for the layer `create` returns. */
export function itFollowsEmissionSpec(
  name: string,
  create: () => ObservableStorage | Promise<ObservableStorage>,
  knownFailures: EmissionBehavior[] = [],
) {
  testEmissionContract(jestRunner, {
    name,
    record: async () => recordEmissions(await create()),
    knownFailures,
  });
}
