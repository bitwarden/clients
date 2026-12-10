import { BitwardenIcon } from "@bitwarden/components";

export type SettingsPageId = "security" | "vault" | "general" | "integrations" | "advanced";

export type SettingsPageGroupId = "account" | "app";

export interface SettingsPageGroup {
  readonly id: SettingsPageGroupId;
  /** i18n key of the group name shown in the nav and in search result breadcrumbs. */
  readonly labelKey: string;
}

export interface SettingsPage {
  readonly id: SettingsPageId;
  readonly group: SettingsPageGroupId;
  /** i18n key of the page name, used for the nav item and the page heading. */
  readonly labelKey: string;
  /** i18n key of the line shown under the page heading. */
  readonly descriptionKey: string;
  readonly icon: BitwardenIcon;
}

export const SETTINGS_PAGE_GROUPS: Readonly<Record<SettingsPageGroupId, SettingsPageGroup>> = {
  account: { id: "account", labelKey: "settingsNavAccount" },
  app: { id: "app", labelKey: "settingsNavDevice" },
};

/** Every settings page, in nav order. The path of each page's route is its id. */
export const SETTINGS_PAGES: readonly SettingsPage[] = [
  {
    id: "security",
    group: "account",
    labelKey: "security",
    descriptionKey: "settingsScopeSecurityDesc",
    icon: "bwi-lock",
  },
  {
    id: "vault",
    group: "account",
    labelKey: "vault",
    descriptionKey: "settingsScopeVaultDesc",
    icon: "bwi-vault",
  },
  {
    id: "general",
    group: "app",
    labelKey: "general",
    descriptionKey: "settingsScopeDeviceDesc",
    icon: "bwi-cog",
  },
  {
    id: "integrations",
    group: "app",
    labelKey: "integrationsHeader",
    descriptionKey: "settingsScopeDeviceDesc",
    icon: "bwi-puzzle",
  },
  {
    id: "advanced",
    group: "app",
    labelKey: "advancedHeader",
    descriptionKey: "settingsScopeDeviceDesc",
    icon: "bwi-sliders",
  },
];

export function getSettingsPage(id: SettingsPageId): SettingsPage {
  const page = SETTINGS_PAGES.find((p) => p.id === id);
  if (page == null) {
    throw new Error(`Unknown settings page: ${id}`);
  }
  return page;
}

/** Route data key holding the `SettingsPageId` of a settings child route. */
export const SETTINGS_PAGE_ROUTE_DATA_KEY = "settingsPage";
