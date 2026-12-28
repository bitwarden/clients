import { FieldSignal, FieldSignals } from "./types";
import { WeightOverrides } from "./weight-overrides";
import { applyWeightOverrides } from "./weight-table";
import { FittedWeights } from "./weights";

describe("applyWeightOverrides", () => {
  it("returns the fitted weights when there are no overrides", () => {
    expect(applyWeightOverrides(FittedWeights, {})).toEqual(FittedWeights);
  });

  it("uses the override of a field signal and leaves every other weight untouched", () => {
    const weights = applyWeightOverrides(FittedWeights, {
      sources: { label: { value: 3, reason: "test" } },
    });

    expect(weights).toEqual({
      ...FittedWeights,
      sources: { ...FittedWeights.sources, label: 3 },
    });
  });

  it("uses the override of a role's starting value and leaves every other weight untouched", () => {
    const weights = applyWeightOverrides(FittedWeights, {
      roleStart: { username: { value: -9, reason: "test" } },
    });

    expect(weights).toEqual({
      ...FittedWeights,
      roleStart: { ...FittedWeights.roleStart, username: -9 },
    });
  });

  it("uses the override of a form signal in one category and leaves the others untouched", () => {
    const weights = applyWeightOverrides(FittedWeights, {
      forms: { "account-login": { onePassword: { value: 9, reason: "test" } } },
    });

    expect(weights).toEqual({
      ...FittedWeights,
      forms: {
        ...FittedWeights.forms,
        "account-login": { ...FittedWeights.forms["account-login"], onePassword: 9 },
      },
    });
  });

  it("uses an override of zero", () => {
    const weights = applyWeightOverrides(FittedWeights, {
      sources: { label: { value: 0, reason: "test" } },
    });

    expect(weights.sources.label).toBe(0);
  });

  it("does not change the fitted weights", () => {
    const before = JSON.parse(JSON.stringify(FittedWeights));

    applyWeightOverrides(FittedWeights, {
      sources: { label: { value: 99, reason: "test" } },
      forms: { search: { noPassword: { value: 99, reason: "test" } } },
    });

    expect(FittedWeights).toEqual(before);
  });
});

describe("the weights in use", () => {
  const { sources } = applyWeightOverrides(FittedWeights, WeightOverrides);
  const textSignals: FieldSignal[] = [
    FieldSignals.Label,
    FieldSignals.NameOrId,
    FieldSignals.PlaceholderOrTitle,
    FieldSignals.LongestMatch,
  ];

  describe.each([FieldSignals.PasswordType, FieldSignals.Autocomplete])("%s", (strong) => {
    it.each(textSignals)("outweighs %s", (text) => {
      expect(sources[strong]).toBeGreaterThan(sources[text]);
    });
  });
});
