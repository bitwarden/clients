import { ChangeDetectionStrategy, Component, inject, OnInit } from "@angular/core";

import { DefaultItemOwnerSettingsState } from "@bitwarden/vault";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSelectComponent } from "../shared/settings-select.component";

/** Setting declarations for the default item owner and collection controls. */
export const DEFAULT_ITEM_OWNER_SETTINGS = {
  defaultItemOwner: {
    id: "defaultItemOwner",
    labelKey: "defaultItemOwner",
    descriptionKey: "defaultItemOwnerDesc",
    keywords: ["settingsSearchKeywordsDefaultItemOwner"],
  },
  defaultItemCollection: {
    id: "defaultItemCollection",
    labelKey: "defaultItemCollection",
    descriptionKey: "defaultItemCollectionDesc",
    keywords: ["settingsSearchKeywordsDefaultItemOwner"],
  },
} satisfies Record<string, SettingDeclaration>;

/** The New item defaults section: default organization and default collection. */
@Component({
  selector: "app-default-item-owner-settings-section",
  templateUrl: "default-item-owner-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DefaultItemOwnerSettingsState],
  imports: [SettingsSelectComponent],
})
export class DefaultItemOwnerSettingsSectionComponent implements OnInit {
  protected readonly settings = DEFAULT_ITEM_OWNER_SETTINGS;
  protected readonly state = inject(DefaultItemOwnerSettingsState);

  ngOnInit(): void {
    this.state.init();
  }
}
