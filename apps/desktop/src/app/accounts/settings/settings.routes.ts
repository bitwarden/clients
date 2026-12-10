import { Type } from "@angular/core";
import { Routes } from "@angular/router";

import { AdvancedSettingsComponent } from "./advanced/advanced-settings.component";
import { GeneralSettingsComponent } from "./general/general-settings.component";
import { IntegrationsSettingsComponent } from "./integrations/integrations-settings.component";
import { SecuritySettingsComponent } from "./security/security-settings.component";
import { SETTINGS_PAGE_ROUTE_DATA_KEY, SETTINGS_PAGES, SettingsPageId } from "./settings-pages";
import { VaultSettingsComponent } from "./vault/vault-settings.component";

const PAGE_COMPONENTS: Readonly<Record<SettingsPageId, Type<unknown>>> = {
  security: SecuritySettingsComponent,
  vault: VaultSettingsComponent,
  general: GeneralSettingsComponent,
  integrations: IntegrationsSettingsComponent,
  advanced: AdvancedSettingsComponent,
};

/** Child routes of the settings layout: one per page, with the first page as the default. */
export const SETTINGS_ROUTES: Routes = [
  { path: "", pathMatch: "full", redirectTo: SETTINGS_PAGES[0].id },
  ...SETTINGS_PAGES.map((page) => ({
    path: page.id,
    component: PAGE_COMPONENTS[page.id],
    data: { [SETTINGS_PAGE_ROUTE_DATA_KEY]: page.id },
  })),
];
