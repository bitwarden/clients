import { NgComponentOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { ActivatedRoute } from "@angular/router";

import { SectionComponent, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SettingsSection } from "./definitions/setting-definition";
import { SettingsStateService } from "./definitions/settings-state.service";
import { SETTINGS_PAGE_ROUTE_DATA_KEY, SettingsPageId, getSettingsPage } from "./settings-pages";

/**
 * A settings page: the sections of the page named in the route data, each as its heading and then
 * its component. A section is hidden when none of its settings are shown.
 */
@Component({
  templateUrl: "settings-page.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, NgComponentOutlet, SectionComponent, TypographyModule],
})
export class SettingsPageComponent {
  private readonly settingsState = inject(SettingsStateService);

  private readonly sections = getSettingsPage(
    inject(ActivatedRoute).snapshot.data[SETTINGS_PAGE_ROUTE_DATA_KEY] as SettingsPageId,
  ).sections;

  protected readonly shownSections = computed(() => {
    const isVisible = this.settingsState.isVisible();
    return this.sections.filter((section) => section.settings.some((s) => isVisible(s.id)));
  });

  protected headingId(section: SettingsSection): string {
    return `settings-section-heading-${section.id}`;
  }
}
