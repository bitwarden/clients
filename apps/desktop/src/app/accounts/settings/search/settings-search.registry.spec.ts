import * as enMessages from "../../../../locales/en/messages.json";
import { SETTINGS_PAGE_GROUPS, SETTINGS_PAGES } from "../settings-pages";

import { searchSettings } from "./search-settings";
import {
  SETTINGS_SEARCH_ENTRIES,
  SETTINGS_SEARCH_ENTRY_IDS,
  settingsSearchRowId,
  withSettingsSearchOverrides,
} from "./settings-search.registry";

const messages: Record<string, unknown> = enMessages;

describe("settings search registry", () => {
  it("has one entry per id, in id order", () => {
    expect(SETTINGS_SEARCH_ENTRIES.map((e) => e.id)).toEqual([...SETTINGS_SEARCH_ENTRY_IDS]);
    expect(new Set(SETTINGS_SEARCH_ENTRY_IDS).size).toBe(SETTINGS_SEARCH_ENTRY_IDS.length);
  });

  it("gives every entry a unique row id derived from its id", () => {
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      expect(entry.rowId).toBe(settingsSearchRowId(entry.id));
    }
    expect(new Set(SETTINGS_SEARCH_ENTRIES.map((e) => e.rowId)).size).toBe(
      SETTINGS_SEARCH_ENTRIES.length,
    );
  });

  it("covers every page", () => {
    const pages = new Set(SETTINGS_SEARCH_ENTRIES.map((e) => e.page));
    expect([...pages].sort()).toEqual(SETTINGS_PAGES.map((p) => p.id).sort());
  });

  it("puts the SSH agent settings on the integrations page", () => {
    const ssh = SETTINGS_SEARCH_ENTRIES.filter((e) => e.id.toLowerCase().includes("ssh"));
    expect(ssh.map((e) => e.id)).toEqual(["enableSshAgent", "sshAgentPromptBehavior"]);
    expect(ssh.every((e) => e.page === "integrations")).toBe(true);
  });

  describe("findability", () => {
    // Searches the real English copy so label and keyword changes are covered.
    const translate = (key: string) =>
      (messages[key] as { message?: string } | undefined)?.message ?? key;
    const search = (query: string) =>
      searchSettings(SETTINGS_SEARCH_ENTRIES, query, translate, () => true).map((r) => r.entry.id);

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
      ["ssh", "enableSshAgent"],
      ["ssh agent", "enableSshAgent"],
    ])("finds %s -> %s", (query, id) => {
      expect(search(query)).toContain(id);
    });

    it.each([
      ["ssh", ["sshAgentPromptBehavior", "enableSshAgent", "runInBackground"]],
      ["ssh agent", ["sshAgentPromptBehavior", "enableSshAgent", "runInBackground"]],
      ["timeout", ["sessionTimeout"]],
    ])("ranks %s with description-only matches last", (query, expected) => {
      expect(search(query)).toEqual(expected);
    });

    it.each(["ssh", "ssh agent"])(
      "ranks run in the background below every row whose label or keywords match %s",
      (query) => {
        const ids = search(query);
        expect(ids).toContain("runInBackground");
        expect(ids[ids.length - 1]).toBe("runInBackground");
      },
    );

    it("does not index the run in the background description as keywords", () => {
      const entry = SETTINGS_SEARCH_ENTRIES.find((e) => e.id === "runInBackground");
      expect(entry?.keywords).toEqual(["startupHeader"]);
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
    for (const group of Object.values(SETTINGS_PAGE_GROUPS)) {
      keys.add(group.labelKey);
    }

    const missing = [...keys].filter((k) => !(k in messages));
    expect(missing).toEqual([]);
  });

  describe("withSettingsSearchOverrides", () => {
    it("replaces keys only on the overridden entries without mutating the input", () => {
      const result = withSettingsSearchOverrides(SETTINGS_SEARCH_ENTRIES, {
        unlockWithBiometrics: { labelKey: "unlockWithTouchId" },
      });

      expect(result.find((e) => e.id === "unlockWithBiometrics")?.labelKey).toBe(
        "unlockWithTouchId",
      );
      expect(SETTINGS_SEARCH_ENTRIES.find((e) => e.id === "unlockWithBiometrics")?.labelKey).toBe(
        "unlockWithBiometrics",
      );
      expect(result.find((e) => e.id === "theme")).toBe(
        SETTINGS_SEARCH_ENTRIES.find((e) => e.id === "theme"),
      );
    });
  });
});
