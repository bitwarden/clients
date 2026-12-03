import { fieldNameRegexPattern } from "./field-name-regex";

describe("fieldNameRegexPattern", () => {
  it.each([
    ["regex=^user", "^user"],
    ["Regex=^User", "^user"],
    ["id=regex=^user", "^user"],
    ["placeholder=regex=email", "email"],
  ])("returns the pattern of %s", (name, pattern) => {
    expect(fieldNameRegexPattern(name)).toBe(pattern);
  });

  it.each(["username", "csv=a,b", "id=username", "other=regex=^user"])(
    "returns undefined for %s",
    (name) => {
      expect(fieldNameRegexPattern(name)).toBeUndefined();
    },
  );
});
