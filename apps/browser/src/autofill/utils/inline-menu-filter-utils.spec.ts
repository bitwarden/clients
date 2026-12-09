import { mock } from "jest-mock-extended";

import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { filterInlineMenuCiphersByEnteredValue } from "./inline-menu-filter-utils";

describe("filterInlineMenuCiphersByEnteredValue", () => {
  const createEntry = (
    id: string,
    name: string | undefined,
    username: string | undefined,
  ): [string, CipherView] => [
    id,
    mock<CipherView>({ name, type: CipherType.Login, login: { username } }),
  ];

  const janeWork = createEntry("cipher-0", "Work account", "jane.doe@example.com");
  const johnPersonal = createEntry("cipher-1", "Personal", "john.doe@example.com");
  const jamieNoUsername = createEntry("cipher-2", "Jamie shared", undefined);
  const entries = [janeWork, johnPersonal, jamieNoUsername];

  it.each(["", "   ", "j", "ja", "  ja  ", "j\u{1F600}", "j😀"])(
    "returns undefined when the entered value is %j",
    (enteredValue) => {
      expect(filterInlineMenuCiphersByEnteredValue(entries, enteredValue, "en")).toBeUndefined();
    },
  );

  it("filters once the trimmed value has the minimum number of characters", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "  jan  ", "en")).toStrictEqual([
      janeWork,
    ]);
  });

  it("counts a character outside the Basic Multilingual Plane as one character", () => {
    const emojiEntry = createEntry("cipher-5", "Emoji", "j😀a@example.com");

    expect(filterInlineMenuCiphersByEnteredValue([emojiEntry], "j😀a", "en")).toStrictEqual([
      emojiEntry,
    ]);
  });

  it("returns the entries whose username starts with the trimmed, case-insensitive value", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "  JANE ", "en")).toStrictEqual([
      janeWork,
    ]);
  });

  it("does not match usernames or names that only contain the value", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "doe", "en")).toStrictEqual([]);
  });

  it("falls back to the cipher name when no username matches", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "work", "en")).toStrictEqual([janeWork]);
  });

  it("does not consider cipher names when a username matches", () => {
    const janeNamedEntry = createEntry("cipher-3", "jane's other login", "other@example.com");

    expect(
      filterInlineMenuCiphersByEnteredValue([janeWork, janeNamedEntry], "jane", "en"),
    ).toStrictEqual([janeWork]);
  });

  it("matches the name of a cipher without a username", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "jamie", "en")).toStrictEqual([
      jamieNoUsername,
    ]);
  });

  it("returns an empty list when nothing matches", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "zed", "en")).toStrictEqual([]);
  });

  it("lowercases with the given locale", () => {
    // Turkish lowercases "I" to the dotless "ı", which a locale-unaware lowercase would not match.
    const dotlessEntry = createEntry("cipher-4", "Ivan", "ıvan@example.com");

    expect(filterInlineMenuCiphersByEnteredValue([dotlessEntry], "IVAN@", "tr")).toStrictEqual([
      dotlessEntry,
    ]);
    expect(filterInlineMenuCiphersByEnteredValue([dotlessEntry], "IVAN@", "en")).toStrictEqual([]);
  });
});
