import * as enMessages from "../../../locales/en/messages.json";

import { SETTINGS_PAGES } from "./settings-pages";

const messages: Record<string, unknown> = enMessages;

const SECTIONS = SETTINGS_PAGES.flatMap((page) => page.sections);
const SETTINGS = SECTIONS.flatMap((section) => Object.values(section.settings));

describe("settings pages", () => {
  it("keys every setting by its id", () => {
    for (const section of SECTIONS) {
      for (const [key, setting] of Object.entries(section.settings)) {
        expect(setting.id).toBe(key);
      }
    }
  });

  it("declares every setting once", () => {
    const ids = SETTINGS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("only references i18n keys that exist in the desktop en messages", () => {
    const keys = new Set<string>();
    for (const page of SETTINGS_PAGES) {
      keys.add(page.labelKey);
      keys.add(page.descriptionKey);
    }
    for (const section of SECTIONS) {
      keys.add(section.headingKey);
    }
    for (const setting of SETTINGS) {
      keys.add(setting.labelKey);
      if (setting.descriptionKey) {
        keys.add(setting.descriptionKey);
      }
      setting.keywords?.forEach((k) => keys.add(k));
    }

    const missing = [...keys].filter((k) => !(k in messages));
    expect(missing).toEqual([]);
  });
});
