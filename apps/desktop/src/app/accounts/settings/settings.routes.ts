import { Routes } from "@angular/router";

import { SettingsPageComponent } from "./settings-page.component";
import { SETTINGS_PAGE_ROUTE_DATA_KEY, SETTINGS_PAGES } from "./settings-pages";

/** Child routes of the settings layout: one per page, with the first page as the default. */
export const SETTINGS_ROUTES: Routes = [
  { path: "", pathMatch: "full", redirectTo: SETTINGS_PAGES[0].id },
  ...SETTINGS_PAGES.map((page) => ({
    path: page.id,
    component: SettingsPageComponent,
    data: { [SETTINGS_PAGE_ROUTE_DATA_KEY]: page.id },
  })),
];
