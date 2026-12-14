import * as enMessages from "../../../locales/en/messages.json";

import { SETTINGS_PAGE_GROUPS, SETTINGS_PAGES } from "./settings-pages";

const messages: Record<string, unknown> = enMessages;

const SECTIONS = SETTINGS_PAGES.flatMap((page) => page.sections);
const SETTINGS = SECTIONS.flatMap((section) => section.settings);

describe("settings pages", () => {
  it("declares every setting once", () => {
    const ids = SETTINGS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("only references i18n keys that exist in the desktop en messages", () => {
    const keys = new Set<string>();
    for (const group of SETTINGS_PAGE_GROUPS) {
      keys.add(group.labelKey);
    }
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
    }

    const missing = [...keys].filter((k) => !(k in messages));
    expect(missing).toEqual([]);
  });
});
