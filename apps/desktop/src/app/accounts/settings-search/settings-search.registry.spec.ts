import { readFileSync } from "fs";
import { join } from "path";

import { searchSettings } from "./search-settings";
import {
  SETTINGS_SEARCH_ENTRIES,
  SETTINGS_SEARCH_ENTRY_IDS,
  SETTINGS_SEARCH_PAGES,
  settingsSearchRowId,
  withSettingsSearchOverrides,
} from "./settings-search.registry";

// New copy introduced with settings search. Remove a key from this set once it is in messages.json.
const PENDING_I18N_KEYS = new Set([
  "settingsSearchKeywordsTimeoutVfo1",
  "settingsSearchKeywordsBiometricsVfo1",
  "settingsSearchKeywordsThemeVfo1",
  "settingsSearchKeywordsAutotypeVfo1",
  "settingsSearchKeywordsScreenshotsVfo1",
  "settingsSearchKeywordsHardwareAccelerationVfo1",
]);

const messages: Record<string, unknown> = JSON.parse(
  readFileSync(join(__dirname, "../../../locales/en/messages.json"), "utf8"),
);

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
    expect([...pages].sort()).toEqual(Object.keys(SETTINGS_SEARCH_PAGES).sort());
  });

  it("puts the SSH agent settings on the integrations page", () => {
    const ssh = SETTINGS_SEARCH_ENTRIES.filter((e) => e.id.toLowerCase().includes("ssh"));
    expect(ssh.map((e) => e.id)).toEqual([
      "enableSshAgent",
      "sshAgentSetup",
      "sshAgentPromptBehavior",
    ]);
    expect(ssh.every((e) => e.page === "integrations")).toBe(true);
  });

  it("puts the agent access settings on the integrations page, in template order", () => {
    const agent = SETTINGS_SEARCH_ENTRIES.filter((e) => e.id.toLowerCase().includes("agentaccess"));
    expect(agent.map((e) => e.id)).toEqual([
      "agentAccessUnavailable",
      "enableAgentAccess",
      "agentAccessConnect",
      "agentAccessPromptBehavior",
    ]);
    expect(agent.every((e) => e.page === "integrations")).toBe(true);
  });

  describe("agent access search", () => {
    // Searches the real English copy so keyword and label changes are covered.
    const translate = (key: string) =>
      (messages[key] as { message?: string } | undefined)?.message ?? key;

    it.each(["claude", "codex", "mcp", "ai", "agent", "assistant", "llm", "bw-access"])(
      "finds the agent access switch for %s",
      (query) => {
        const ids = searchSettings(SETTINGS_SEARCH_ENTRIES, query, translate, () => true).map(
          (r) => r.entry.id,
        );
        expect(ids).toContain("enableAgentAccess");
      },
    );

    it("finds the connect row while agent access is on", () => {
      const ids = searchSettings(
        SETTINGS_SEARCH_ENTRIES,
        "connect an agent",
        translate,
        () => true,
      ).map((r) => r.entry.id);

      expect(ids[0]).toBe("agentAccessConnect");
    });

    it("falls back to the switch for connect searches while agent access is off", () => {
      const off = (id: string) =>
        !["agentAccessUnavailable", "agentAccessConnect", "agentAccessPromptBehavior"].includes(id);

      for (const query of ["connect an agent", "set up claude", "setup codex"]) {
        const ids = searchSettings(SETTINGS_SEARCH_ENTRIES, query, translate, off).map(
          (r) => r.entry.id,
        );
        expect(ids).toEqual(["enableAgentAccess"]);
      }
    });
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
      ["ssh", "sshAgentSetup"],
      ["git", "sshAgentSetup"],
      ["ssh and git", "sshAgentSetup"],
      ["use with ssh", "sshAgentSetup"],
      ["ssh agent", "sshAgentSetup"],
      ["ssh agent", "enableSshAgent"],
      ["agent", "agentAccessUnavailable"],
      ["agent access", "agentAccessUnavailable"],
    ])("finds %s -> %s", (query, id) => {
      expect(search(query)).toContain(id);
    });

    it.each([
      ["ssh", ["sshAgentPromptBehavior", "enableSshAgent", "sshAgentSetup", "runInBackground"]],
      [
        "ssh agent",
        ["sshAgentPromptBehavior", "enableSshAgent", "sshAgentSetup", "runInBackground"],
      ],
      ["git", ["sshAgentSetup"]],
      ["timeout", ["sessionTimeout"]],
    ])("ranks %s with description-only matches last", (query, expected) => {
      expect(search(query)).toEqual(expected);
    });

    it.each(["ssh", "ssh agent", "agent", "agent access"])(
      "ranks run in the background below every row whose label or keywords match %s",
      (query) => {
        const ids = search(query);
        expect(ids).toContain("runInBackground");
        expect(ids[ids.length - 1]).toBe("runInBackground");
      },
    );

    it("ranks the SSH client setup row above run in the background for ssh agent", () => {
      const ids = search("ssh agent");
      expect(ids.indexOf("sshAgentSetup")).toBeLessThan(ids.indexOf("runInBackground"));
    });

    it("does not index the run in the background description as keywords", () => {
      const entry = SETTINGS_SEARCH_ENTRIES.find((e) => e.id === "runInBackground");
      expect(entry?.keywords).toEqual(["startupHeader"]);
    });

    it("finds the SSH client setup row when only it is visible", () => {
      const onlySetup = (id: string) => id === "sshAgentSetup";
      const ids = searchSettings(SETTINGS_SEARCH_ENTRIES, "ssh", translate, onlySetup).map(
        (r) => r.entry.id,
      );
      expect(ids).toEqual(["sshAgentSetup"]);
    });
  });

  describe("account page search", () => {
    // Searches the real English copy so keyword and label changes are covered.
    const translate = (key: string) =>
      (messages[key] as { message?: string } | undefined)?.message ?? key;
    const search = (query: string) =>
      searchSettings(SETTINGS_SEARCH_ENTRIES, query, translate, () => true).map((r) => r.entry);

    it.each([
      ["master", "changePassword", "security"],
      ["avatar", "avatarColor", "account"],
      ["api key", "apiKey", "security"],
      ["emergency", "emergencyAccessTrusted", "emergencyAccess"],
      ["emergency", "emergencyAccessGrantee", "emergencyAccess"],
      ["premium", "premiumStatus", "premium"],
      ["premium", "licenseFile", "premium"],
      ["kdf", "kdfSettings", "security"],
      ["fingerprint", "fingerprintPhrase", "security"],
      ["delete account", "deleteAccount", "account"],
      ["device", "newDeviceLoginProtection", "security"],
      ["add contact", "emergencyAccessTrusted", "emergencyAccess"],
      ["update license", "licenseFile", "premium"],
      ["rotate", "apiKey", "security"],
      ["two-step", "twoFactorWebVault", "security"],
      ["passkey", "passkeyLogin", "security"],
      ["change email", "changeEmail", "account"],
      ["purge", "purgeVault", "account"],
      ["deauthorize", "deauthorizeSessions", "account"],
    ] as const)("finds %s -> %s on the %s page", (query, id, page) => {
      const entry = search(query).find((e) => e.id === id);
      expect(entry?.page).toBe(page);
    });

    it("ranks the entry whose label starts with the query first", () => {
      expect(search("master")[0].id).toBe("changePassword");
      expect(search("avatar")[0].id).toBe("avatarColor");
      expect(search("fingerprint")[0].id).toBe("fingerprintPhrase");
      expect(search("delete account")[0].id).toBe("deleteAccount");
      expect(search("api key")[0].id).toBe("apiKey");
    });

    it("hides entries the host reports as not rendered", () => {
      const hidden = (id: string) => id !== "changePassword";
      const ids = searchSettings(SETTINGS_SEARCH_ENTRIES, "master", translate, hidden).map(
        (r) => r.entry.id,
      );
      expect(ids).not.toContain("changePassword");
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
    for (const page of Object.values(SETTINGS_SEARCH_PAGES)) {
      keys.add(page.labelKey);
      keys.add(page.scopeLabelKey);
    }

    const missing = [...keys].filter((k) => !(k in messages) && !PENDING_I18N_KEYS.has(k));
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
