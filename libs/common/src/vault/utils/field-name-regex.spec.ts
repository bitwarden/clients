import {
  fieldNameRegexPattern,
  normalizedFieldName,
  unprefixedRegexPattern,
} from "./field-name-regex";

describe("fieldNameRegexPattern", () => {
  it.each([
    ["regex=^user", "^user"],
    ["Regex=^User", "^User"],
    ["id=regex=^user", "^user"],
    ["ID=REGEX=^\\D+$", "^\\D+$"],
    ["placeholder=regex=email", "email"],
    ["regex=^a(?=b)", "^a(?=b)"],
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

describe("normalizedFieldName", () => {
  it.each([
    ["UserName", "username"],
    ["CSV=A,B", "csv=a,b"],
    ["Regex=^\\S+$", "regex=^\\S+$"],
    ["Label=REGEX=\\W", "label=regex=\\W"],
  ])("normalizes %s", (name, normalized) => {
    expect(normalizedFieldName(name)).toBe(normalized);
  });
});

describe("unprefixedRegexPattern", () => {
  it("returns the pattern of a name starting with regex=", () => {
    expect(unprefixedRegexPattern("regex=^\\D=x")).toBe("^\\D=x");
  });

  it("returns undefined for other names", () => {
    expect(unprefixedRegexPattern("id=regex=^user")).toBeUndefined();
  });
});
