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

  it("returns undefined when there are fewer entries than the minimum", () => {
    expect(filterInlineMenuCiphersByEnteredValue([janeWork], "jane", "en")).toBeUndefined();
  });

  it("filters once there are the minimum number of entries", () => {
    expect(
      filterInlineMenuCiphersByEnteredValue([janeWork, johnPersonal], "jane", "en"),
    ).toStrictEqual([janeWork]);
  });

  it("filters once the trimmed value has the minimum number of characters", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "  jan  ", "en")).toStrictEqual([
      janeWork,
    ]);
  });

  it("counts a character outside the Basic Multilingual Plane as one character", () => {
    const emojiEntry = createEntry("cipher-5", "Emoji", "j😀a@example.com");

    expect(
      filterInlineMenuCiphersByEnteredValue([emojiEntry, janeWork], "j😀a", "en"),
    ).toStrictEqual([emojiEntry]);
  });

  it("returns the entries whose username starts with the trimmed, case-insensitive value", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "  JANE ", "en")).toStrictEqual([
      janeWork,
    ]);
  });

  it("does not match usernames or names that only contain the value", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "doe", "en")).toStrictEqual([]);
  });

  it("returns the entries whose name starts with the value", () => {
    expect(filterInlineMenuCiphersByEnteredValue(entries, "work", "en")).toStrictEqual([janeWork]);
  });

  it("returns entries matched by username and entries matched by name together", () => {
    const janeNamedEntry = createEntry("cipher-3", "jane's other login", "other@example.com");

    expect(
      filterInlineMenuCiphersByEnteredValue([janeWork, janeNamedEntry, johnPersonal], "jane", "en"),
    ).toStrictEqual([janeWork, janeNamedEntry]);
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

    expect(
      filterInlineMenuCiphersByEnteredValue([dotlessEntry, janeWork], "IVAN@", "tr"),
    ).toStrictEqual([dotlessEntry]);
    expect(
      filterInlineMenuCiphersByEnteredValue([dotlessEntry, janeWork], "IVAN@", "en"),
    ).toStrictEqual([]);
  });
});
