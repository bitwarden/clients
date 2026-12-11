import { Signal, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map } from "rxjs/operators";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BitwardenIcon } from "@bitwarden/components";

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
  readonly icon: BitwardenIcon;
  /** The page's cards, in order. */
  readonly sections: readonly SettingsSection[];
}

/** A group of pages in the nav, e.g. the settings of the active account. */
export interface SettingsPageGroup {
  readonly id: string;
  /** i18n key of the group name shown in the nav and in search result breadcrumbs. */
  readonly labelKey: string;
  /**
   * Text shown under the group name, which also becomes part of the group's accessible name.
   * Runs once in the Settings view's injection context.
   */
  readonly sublabel?: () => Signal<string | undefined>;
  /** The group's pages, in nav order. The path of each page's route is its id. */
  readonly pages: readonly SettingsPage[];
}

/** Every settings page, grouped, in nav order. */
export const SETTINGS_PAGE_GROUPS: readonly SettingsPageGroup[] = [
  {
    id: "account",
    labelKey: "settingsNavAccount",
    sublabel: () =>
      toSignal(inject(AccountService).activeAccount$.pipe(map((account) => account?.email))),
    pages: [
      {
        id: "security",
        labelKey: "security",
        descriptionKey: "settingsScopeAccountDesc",
        icon: "bwi-lock",
        sections: SECURITY_SETTINGS_SECTIONS,
      },
      {
        id: "vault",
        labelKey: "vault",
        descriptionKey: "settingsScopeAccountDesc",
        icon: "bwi-vault",
        sections: VAULT_SETTINGS_SECTIONS,
      },
    ],
  },
  {
    id: "app",
    labelKey: "settingsNavDevice",
    pages: [
      {
        id: "general",
        labelKey: "general",
        descriptionKey: "settingsScopeDeviceDesc",
        icon: "bwi-cog",
        sections: GENERAL_SETTINGS_SECTIONS,
      },
      {
        id: "integrations",
        labelKey: "integrationsHeader",
        descriptionKey: "settingsScopeDeviceDesc",
        icon: "bwi-puzzle",
        sections: INTEGRATIONS_SETTINGS_SECTIONS,
      },
      {
        id: "advanced",
        labelKey: "advancedHeader",
        descriptionKey: "settingsScopeDeviceDesc",
        icon: "bwi-sliders",
        sections: ADVANCED_SETTINGS_SECTIONS,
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

/** The nav group that contains page `id`. */
export function getSettingsPageGroup(id: SettingsPageId): SettingsPageGroup {
  const group = SETTINGS_PAGE_GROUPS.find((g) => g.pages.some((p) => p.id === id));
  if (group == null) {
    throw new Error(`Unknown settings page: ${id}`);
  }
  return group;
}

/** Route data key holding the `SettingsPageId` of a settings child route. */
export const SETTINGS_PAGE_ROUTE_DATA_KEY = "settingsPage";
