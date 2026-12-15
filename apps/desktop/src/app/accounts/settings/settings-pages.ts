import { SettingsSection } from "./definitions/setting-definition";
import { GENERAL_SETTINGS_SECTIONS } from "./general/general-settings.sections";

export type SettingsPageId = "general";

export interface SettingsPage {
  readonly id: SettingsPageId;
  /** i18n key of the page name, used for the nav item and the breadcrumb. */
  readonly labelKey: string;
  /** i18n key of the line shown at the top of the page. */
  readonly descriptionKey: string;
  /** The page's cards, in order. */
  readonly sections: readonly SettingsSection[];
}

/** A group of pages, e.g. the settings of this device. */
export interface SettingsPageGroup {
  readonly id: string;
  /** The group's pages, in nav order. The path of each page's route is its id. */
  readonly pages: readonly SettingsPage[];
}

/** Every settings page, grouped, in nav order. */
export const SETTINGS_PAGE_GROUPS: readonly SettingsPageGroup[] = [
  {
    id: "app",
    pages: [
      {
        id: "general",
        labelKey: "general",
        descriptionKey: "settingsScopeDeviceDesc",
        sections: GENERAL_SETTINGS_SECTIONS,
      },
    ],
  },
];

/** Every settings page, in nav order. */
export const SETTINGS_PAGES: readonly SettingsPage[] = SETTINGS_PAGE_GROUPS.flatMap(
  (group) => group.pages,
);

export function getSettingsPage(id: SettingsPageId): SettingsPage {
  const page = SETTINGS_PAGES.find((p) => p.id === id);
  if (page == null) {
    throw new Error(`Unknown settings page: ${id}`);
  }
  return page;
}

/** Route data key holding the `SettingsPageId` of a settings child route. */
export const SETTINGS_PAGE_ROUTE_DATA_KEY = "settingsPage";
