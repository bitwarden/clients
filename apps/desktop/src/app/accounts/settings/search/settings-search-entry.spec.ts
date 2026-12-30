import * as enMessages from "../../../../locales/en/messages.json";
import { SettingsSection } from "../definitions/setting-definition";
import { SETTINGS_PAGES } from "../settings-pages";

import { searchSettings } from "./search-settings";
import { settingsSearchEntry } from "./settings-search-entry";

const messages: Record<string, unknown> = enMessages;

const SETTINGS_SEARCH_ENTRIES = SETTINGS_PAGES.flatMap((page) =>
  page.sections.flatMap((section) =>
    Object.values(section.settings).map((setting) =>
      settingsSearchEntry(page.id, section, setting),
    ),
  ),
);

describe("settings search entries", () => {
  const section: SettingsSection = {
    id: "test",
    headingKey: "testHeader",
    component: class {},
    settings: { testRow: { id: "testRow", labelKey: "testLabel", keywords: ["testKeyword"] } },
  };

  it("adds the page and the section's heading to a setting", () => {
    expect(settingsSearchEntry("general", section, section.settings.testRow)).toEqual({
      id: "testRow",
      page: "general",
      labelKey: "testLabel",
      keywords: ["testHeader", "testKeyword"],
    });
  });

  describe("findability", () => {
    // Searches the real English text so label and keyword changes are covered.
    const translate = (key: string) =>
      (messages[key] as { message?: string } | undefined)?.message ?? key;
    const search = (query: string) =>
      searchSettings(SETTINGS_SEARCH_ENTRIES, query, translate).map((r) => r.entry.id);

    it.each(SETTINGS_SEARCH_ENTRIES.map((e) => [e.id, e] as const))(
      "finds %s by its full visible label and by each word of it",
      (_id, entry) => {
        const label = translate(entry.labelKey);
        expect(search(label)).toContain(entry.id);
        for (const word of label.split(/\s+/).filter((w) => w.length >= 3)) {
          expect(search(word)).toContain(entry.id);
        }
      },
    );

    it.each([
      ["dark mode", ["theme"]],
      ["background", ["runInBackground", "openAtLogin"]],
      [
        "password",
        [
          "requireMasterPasswordOnAppRestart",
          "showFavicons",
          "autotype",
          "autotypeGa",
          "showQuickCopyActions",
        ],
      ],
    ])("ranks %s with label matches first", (query, expected) => {
      expect(search(query)).toEqual(expected);
    });
  });
});
