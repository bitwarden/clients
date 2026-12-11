import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { ActivatedRoute } from "@angular/router";

import { SettingsSectionsComponent } from "./definitions/settings-sections.component";
import { SETTINGS_PAGE_ROUTE_DATA_KEY, SettingsPageId, getSettingsPage } from "./settings-pages";

/** A settings page: the sections of the page named in the route data. */
@Component({
  template: `<app-settings-sections [sections]="sections" />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSectionsComponent],
})
export class SettingsPageComponent {
  protected readonly sections = getSettingsPage(
    inject(ActivatedRoute).snapshot.data[SETTINGS_PAGE_ROUTE_DATA_KEY] as SettingsPageId,
  ).sections;
}
