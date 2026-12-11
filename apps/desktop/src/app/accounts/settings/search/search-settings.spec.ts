import { normalizeSettingsSearchText, searchSettings } from "./search-settings";
import { SettingsSearchEntry } from "./settings-search.registry";

const TRANSLATIONS: Record<string, string> = {
  themeLabel: "Theme",
  themeDesc: "Change the application's color theme.",
  themeKeywords: "Dark mode, light mode",
  appearance: "Appearance",
  languageLabel: "Language",
  languageDesc: "Change the language used by the application.",
  pinLabel: "Unlock with PIN",
  screenshotsLabel: "Allow screenshots",
  screenshotsDesc: "Let other apps capture this window.",
  accentLabel: "Préférence de thème",
};

const translate = (key: string) => TRANSLATIONS[key] ?? key;
const allVisible = () => true;

function entry(
  id: string,
  page: SettingsSearchEntry["page"],
  labelKey: string,
  extra: Partial<SettingsSearchEntry> = {},
): SettingsSearchEntry {
  return { id, page, labelKey, ...extra };
}

const ENTRIES: SettingsSearchEntry[] = [
  entry("language", "general", "languageLabel", {
    descriptionKey: "languageDesc",
    keywords: ["appearance"],
  }),
  entry("theme", "general", "themeLabel", {
    descriptionKey: "themeDesc",
    keywords: ["appearance", "themeKeywords"],
  }),
  entry("unlockWithPin", "security", "pinLabel"),
  entry("allowScreenshots", "advanced", "screenshotsLabel", { descriptionKey: "screenshotsDesc" }),
];

const ids = (results: { entry: SettingsSearchEntry }[]) => results.map((r) => r.entry.id);

describe("normalizeSettingsSearchText", () => {
  it("lower-cases, strips diacritics, and collapses whitespace", () => {
    expect(normalizeSettingsSearchText("  Préférence   de\tTHÈME ")).toBe("preference de theme");
  });
});

describe("searchSettings", () => {
  it.each(["", "   ", "\t"])("returns nothing for a blank query (%j)", (query) => {
    expect(searchSettings(ENTRIES, query, translate, allVisible)).toEqual([]);
  });

  it("matches case- and diacritic-insensitively in both directions", () => {
    expect(ids(searchSettings(ENTRIES, "THEME", translate, allVisible))).toEqual(["theme"]);
    const accented = [entry("theme", "general", "accentLabel")];
    expect(ids(searchSettings(accented, "preference", translate, allVisible))).toEqual(["theme"]);
    expect(ids(searchSettings(ENTRIES, "thème", translate, allVisible))).toEqual(["theme"]);
  });

  it("requires every query word to match (AND), across fields", () => {
    expect(ids(searchSettings(ENTRIES, "theme dark", translate, allVisible))).toEqual(["theme"]);
    expect(searchSettings(ENTRIES, "theme nonexistentword", translate, allVisible)).toEqual([]);
  });

  it("matches descriptions and translated keywords, but not page ids", () => {
    expect(ids(searchSettings(ENTRIES, "capture", translate, allVisible))).toEqual([
      "allowScreenshots",
    ]);
    expect(ids(searchSettings(ENTRIES, "light mode", translate, allVisible))).toEqual(["theme"]);
    expect(searchSettings(ENTRIES, "advanced", translate, allVisible)).toEqual([]);
  });

  it("ranks label prefix, then label contains, then other matches", () => {
    const results = searchSettings(
      [
        entry("theme", "general", "themeLabel", { descriptionKey: "pinLabel" }),
        entry("unlockWithPin", "security", "pinLabel"),
        entry("language", "general", "pinCodeLabel"),
      ],
      "pin",
      (key) => (key === "pinCodeLabel" ? "PIN code" : translate(key)),
      allVisible,
    );

    expect(ids(results)).toEqual(["language", "unlockWithPin", "theme"]);
  });

  it("ranks rows with fewer description-only query words first within the same rank", () => {
    const entries = [
      entry("theme", "general", "themeLabel", { descriptionKey: "descBoth" }),
      entry("language", "general", "languageLabel", {
        keywords: ["kwSsh"],
        descriptionKey: "descBoth",
      }),
    ];
    const tr = (key: string) =>
      ({ ...TRANSLATIONS, descBoth: "ssh agent", kwSsh: "ssh" })[key] ?? key;

    expect(ids(searchSettings(entries, "ssh agent", tr, allVisible))).toEqual([
      "language",
      "theme",
    ]);
  });

  it("only ranks as label contains when every word is in the label", () => {
    const entries = [
      entry("theme", "general", "themeLabel", { keywords: ["themeKeywords"] }),
      entry("language", "general", "darkThemeLabel"),
    ];
    const tr = (key: string) => (key === "darkThemeLabel" ? "Dark theme" : translate(key));

    expect(ids(searchSettings(entries, "theme dark", tr, allVisible))).toEqual([
      "language",
      "theme",
    ]);
  });

  it("keeps registry order for equal ranks (stable)", () => {
    const results = searchSettings(ENTRIES, "change", translate, allVisible);
    expect(ids(results)).toEqual(["language", "theme"]);
    const reversed = searchSettings([...ENTRIES].reverse(), "change", translate, allVisible);
    expect(ids(reversed)).toEqual(["theme", "language"]);
  });

  it("excludes entries the host reports as not visible", () => {
    const isVisible = (id: string) => id !== "theme";
    expect(ids(searchSettings(ENTRIES, "appearance", translate, isVisible))).toEqual(["language"]);
  });

  it("returns the entry and its translated label", () => {
    const [result] = searchSettings(ENTRIES, "screenshots", translate, allVisible);
    expect(result).toEqual({ entry: ENTRIES[3], label: "Allow screenshots" });
  });
});
