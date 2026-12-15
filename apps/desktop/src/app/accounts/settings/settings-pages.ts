import { ADVANCED_SETTINGS_SECTIONS } from "./advanced/advanced-settings.sections";
import { SettingsSection } from "./definitions/setting-definition";
import { GENERAL_SETTINGS_SECTIONS } from "./general/general-settings.sections";
import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations/integrations-settings.sections";
import { SECURITY_SETTINGS_SECTIONS } from "./security/security-settings.sections";
import { VAULT_SETTINGS_SECTIONS } from "./vault/vault-settings.sections";

export type SettingsPageId = "security" | "vault" | "general" | "integrations" | "advanced";

export interface SettingsPage {
  readonly id: SettingsPageId;
  /** i18n key of the page name, used for the nav item and the page heading. */
  readonly labelKey: string;
  /** i18n key of the line shown under the page heading. */
  readonly descriptionKey: string;
  /** The page's cards, in order. */
  readonly sections: readonly SettingsSection[];
}

/** Every settings page, in nav order. The path of each page's route is its id. */
export const SETTINGS_PAGES: readonly SettingsPage[] = [
  {
    id: "security",
    labelKey: "security",
    descriptionKey: "settingsScopeAccountDesc",
    sections: SECURITY_SETTINGS_SECTIONS,
  },
  {
    id: "vault",
    labelKey: "vault",
    descriptionKey: "settingsScopeAccountDesc",
    sections: VAULT_SETTINGS_SECTIONS,
  },
  {
    id: "general",
    labelKey: "general",
    descriptionKey: "settingsScopeDeviceDesc",
    sections: GENERAL_SETTINGS_SECTIONS,
  },
  {
    id: "integrations",
    labelKey: "integrationsHeader",
    descriptionKey: "settingsScopeDeviceDesc",
    sections: INTEGRATIONS_SETTINGS_SECTIONS,
  },
  {
    id: "advanced",
    labelKey: "advancedHeader",
    descriptionKey: "settingsScopeDeviceDesc",
    sections: ADVANCED_SETTINGS_SECTIONS,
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
