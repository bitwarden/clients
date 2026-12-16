import { clean } from "../../components/approve-agent-request.component";

import {
  escapeUnsafeText,
  hasUnsafeMaskedText,
  sanitizeAgentText,
  stripUnsafeText,
} from "./agent-text";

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

describe("shared unsafe-character rules", () => {
  const u = (...c: number[]) => String.fromCodePoint(...c);
  const hidden = [
    ["hangul filler U+3164", u(0x3164)],
    ["hangul choseong filler U+115F", u(0x115f)],
    ["hangul jungseong filler U+1160", u(0x1160)],
    ["halfwidth hangul filler U+FFA0", u(0xffa0)],
    ["combining grapheme joiner U+034F", u(0x34f)],
    ["khmer inherent vowel U+17B4", u(0x17b4)],
    ["braille blank U+2800", u(0x2800)],
    ["bidi override U+202E", u(0x202e)],
    ["tag character U+E0041", u(0xe0041)],
  ] as const;

  it.each(hidden)("removes %s in the validator and the dialog alike", (_label, ch) => {
    expect(stripUnsafeText(`a${ch}b`)).toBe("ab");
    expect(clean(`a${ch}b`, 50)).toBe("ab");
    expect(hasUnsafeMaskedText(`a${ch}b`)).toBe(true);
  });

  it.each([
    ["ideographic space", u(0x3000)],
    ["en space", u(0x2002)],
  ])("turns %s into a plain space in the validator and the dialog alike", (_label, ch) => {
    expect(stripUnsafeText(`a${ch}b`)).toBe("a b");
    expect(clean(`a${ch}b`, 50)).toBe("a b");
    expect(hasUnsafeMaskedText(`a${ch}b`)).toBe(true);
  });

  it.each([
    ["heart with VS16", u(0x2764, 0xfe0f)],
    ["family ZWJ sequence", u(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467, 0x200d, 0x1f466)],
    ["skin tone emoji", u(0x1f44d, 0x1f3fd)],
    ["keycap sequence", u(0x31, 0xfe0f, 0x20e3)],
    ["Persian ZWNJ", `می${u(0x200c)}خواهم`],
    ["Persian ZWNJ after a mark", `ک${u(0x64d, 0x200c)}ب`],
  ])("keeps %s in the validator, the dialog and masked text alike", (_label, text) => {
    expect(stripUnsafeText(text)).toBe(text);
    expect(clean(text, 50)).toBe(text);
    expect(hasUnsafeMaskedText(text)).toBe(false);
    expect(escapeUnsafeText(text)).toBe(text);
  });

  it.each([
    ["ZWJ between letters", `a${u(0x200d)}b`],
    ["ZWNJ between Latin and a space", `a${u(0x200c)} b`],
    ["leading ZWNJ", `${u(0x200c)}ab`],
    ["lone VS16 after a letter", `a${u(0xfe0f)}`],
    ["ZWJ after an emoji with nothing following", `${u(0x2764, 0x200d)}`],
  ])("rejects %s", (_label, text) => {
    expect(hasUnsafeMaskedText(text)).toBe(true);
    expect(stripUnsafeText(text)).not.toBe(text);
    expect(clean(text, 50)).toBe(stripUnsafeText(text));
  });

  it("allows a no-break space in masked values but still turns it into a space elsewhere", () => {
    expect(hasUnsafeMaskedText(`a${u(0xa0)}b`)).toBe(false);
    expect(stripUnsafeText(`a${u(0xa0)}b`)).toBe("a b");
  });

  it("allows line breaks, tabs and ordinary spaces in masked values", () => {
    expect(hasUnsafeMaskedText("line one\n\tline two  ")).toBe(false);
  });

  it("flags a name made only of fillers as empty", () => {
    expect(stripUnsafeText(u(0x3164, 0x2800, 0x115f))).toBe("");
  });

  it("escapes every unsafe character and non-ASCII space visibly", () => {
    expect(escapeUnsafeText(`a${u(0x2800)}b${u(0xa0)}c${u(0x200d)}d e`)).toBe(
      "a⟨U+2800⟩b⟨U+00A0⟩c⟨U+200D⟩d e",
    );
  });
});
