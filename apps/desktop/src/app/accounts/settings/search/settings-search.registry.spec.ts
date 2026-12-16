import * as enMessages from "../../../../locales/en/messages.json";
import { SettingsSection } from "../definitions/setting-definition";
import { SETTINGS_PAGE_GROUPS, SETTINGS_PAGES } from "../settings-pages";

import { searchSettings } from "./search-settings";
import { collectSettingsSearch } from "./settings-search.registry";

const messages: Record<string, unknown> = enMessages;

const SETTINGS_SEARCH_ENTRIES = collectSettingsSearch(SETTINGS_PAGES).flatMap(
  (section) => section.entries,
);

describe("settings search registry", () => {
  it("lists every setting once", () => {
    const ids = SETTINGS_SEARCH_ENTRIES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("adds a section's heading to its settings' keywords", () => {
    const section: SettingsSection = {
      id: "test",
      headingKey: "testHeader",
      component: class {},
      settings: [{ id: "testRow", labelKey: "testLabel", keywords: ["testKeyword"] }],
    };

    const [{ entries }] = collectSettingsSearch([{ id: "general", sections: [section] }]);

    expect(entries).toEqual([
      {
        id: "testRow",
        page: "general",
        labelKey: "testLabel",
        keywords: ["testHeader", "testKeyword"],
      },
    ]);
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
      ["ssh", ["sshAgentPromptBehavior", "enableSshAgent", "runInBackground"]],
      ["ssh agent", ["sshAgentPromptBehavior", "enableSshAgent", "runInBackground"]],
      ["timeout", ["sessionTimeout"]],
    ])("ranks %s with description-only matches last", (query, expected) => {
      expect(search(query)).toEqual(expected);
    });

    it("finds the agent access settings by 'agent'", () => {
      expect(search("agent")).toEqual(
        expect.arrayContaining([
          "enableAgentAccess",
          "agentAccessConnect",
          "agentAccessPromptBehavior",
          "agentCapabilityRead",
          "agentCapabilityWrite",
          "agentCapabilityDelete",
          "agentCapabilitySends",
        ]),
      );
    });

    // The capability rows are hidden while agent access is off, so the switch has to answer.
    it.each(["delete", "trash", "send", "sends", "permissions", "create", "read"])(
      "finds the Allow agent access switch by the capability term '%s'",
      (query) => {
        expect(search(query)).toContain("enableAgentAccess");
      },
    );

    it.each([
      ["claude", "agentAccessConnect"],
      ["approve", "agentAccessPromptBehavior"],
      ["trash", "agentCapabilityDelete"],
      ["what agents can do", "agentCapabilityRead"],
    ])("finds %s through %s", (query, id) => {
      expect(search(query)).toContain(id);
    });
  });

  it("only references i18n keys that exist in the desktop en messages", () => {
    const keys = new Set<string>();
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      keys.add(entry.labelKey);
      if (entry.descriptionKey) {
        keys.add(entry.descriptionKey);
      }
      entry.keywords?.forEach((k) => keys.add(k));
    }
    for (const page of SETTINGS_PAGES) {
      keys.add(page.labelKey);
      keys.add(page.descriptionKey);
    }
    for (const group of SETTINGS_PAGE_GROUPS) {
      keys.add(group.labelKey);
    }

    const missing = [...keys].filter((k) => !(k in messages));
    expect(missing).toEqual([]);
  });
});
