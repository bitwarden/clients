import { sanitizeAgentText } from "./agent-text";

describe("sanitizeAgentText", () => {
  it.each([
    ["a null value", null, ""],
    ["an undefined value", undefined, ""],
    ["plain text", "Work email", "Work email"],
    ["bidi overrides", "pay‮fdp.exe⁦x⁩", "payfdp.exex"],
    ["bidi marks", "a‎b‏c؜d", "abcd"],
    ["zero-width characters", "pass​word﻿", "password"],
    ["C0 and C1 controls", "a\u0000b\u001Bc\u007Fd\u0085e", "abcde"],
    ["tag characters", "a\u{E0001}\u{E0041}\u{E007F}b\u{E0000}c", "abc"],
    ["variation selectors", "a\uFE00b\u{E0100}c", "abc"],
    ["private-use characters", "a\uE000b\u{F0000}c", "abc"],
    ["unassigned code points", "a\u0378b", "ab"],
    ["unpaired surrogates", "a\uD800b\uDC00c", "abc"],
    [
      "line breaks as spaces",
      "first\nsecond\r\nthird\tfourth\u2028x",
      "first second  third fourth x",
    ],
  ])("handles %s", (_label, input, expected) => {
    expect(sanitizeAgentText(input)).toBe(expected);
  });

  it("truncates to 100 code points without splitting a surrogate pair", () => {
    const result = sanitizeAgentText("😀".repeat(150));
    expect(Array.from(result)).toHaveLength(100);
    expect(result).toBe("😀".repeat(100));
  });

  it("trims surrounding whitespace", () => {
    expect(sanitizeAgentText("  name \n")).toBe("name");
  });
});
