import * as enMessages from "../../../../locales/en/messages.json";
import { SettingsSection } from "../definitions/setting-definition";
import { SETTINGS_PAGES } from "../settings-pages";

import { searchSettings } from "./search-settings";
import { collectSettingsSearch, settingsSearchEntry } from "./settings-search.registry";

const messages: Record<string, unknown> = enMessages;

const SETTINGS_SEARCH_ENTRIES = collectSettingsSearch(SETTINGS_PAGES).flatMap((section) =>
  Object.values(section.settings).map((setting) => settingsSearchEntry(section, setting)),
);

describe("settings search registry", () => {
  const section: SettingsSection = {
    id: "test",
    headingKey: "testHeader",
    component: class {},
    settings: { testRow: { id: "testRow", labelKey: "testLabel", keywords: ["testKeyword"] } },
  };

  it("tags each section with its page, in page and section order", () => {
    const other: SettingsSection = { ...section, id: "other" };

    const sections = collectSettingsSearch([{ id: "general", sections: [section, other] }]);

    expect(sections.map((s) => [s.page, s.id])).toEqual([
      ["general", "test"],
      ["general", "other"],
    ]);
  });

  it("adds a section's heading to its settings' keywords", () => {
    const [tagged] = collectSettingsSearch([{ id: "general", sections: [section] }]);

    expect(settingsSearchEntry(tagged, section.settings.testRow)).toEqual({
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
      ["password", ["showFavicons", "showQuickCopyActions"]],
    ])("ranks %s with label matches first", (query, expected) => {
      expect(search(query)).toEqual(expected);
    });
  });
});
