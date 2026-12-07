import { CoseAlgorithm, isCoseAlgorithm } from "./cose-algorithm";

describe("isCoseAlgorithm", () => {
  it.each(Object.values(CoseAlgorithm))("returns true for CoseAlgorithm value %i", (value) => {
    expect(isCoseAlgorithm(value)).toBe(true);
  });

  it.each([0, 3, -1, -260, NaN, 1.5])("returns false for unknown number %p", (value) => {
    expect(isCoseAlgorithm(value)).toBe(false);
  });

  it.each([null, undefined, "-7", true, {}, []])("returns false for %p", (value) => {
    expect(isCoseAlgorithm(value)).toBe(false);
  });
});
