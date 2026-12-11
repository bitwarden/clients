import { NgComponentOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, input } from "@angular/core";

import { TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SettingsSearchStateService } from "../search/settings-search-state.service";

import { SettingsSection } from "./setting-definition";

/**
 * Renders settings sections in order: the section's heading, then its component. A section is
 * hidden when none of its settings are shown.
 */
@Component({
  selector: "app-settings-sections",
  templateUrl: "settings-sections.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, NgComponentOutlet, TypographyModule],
})
export class SettingsSectionsComponent {
  private readonly searchState = inject(SettingsSearchStateService);

  readonly sections = input.required<readonly SettingsSection[]>();

  protected isShown(section: SettingsSection): boolean {
    const isVisible = this.searchState.isVisible();
    return section.settings.length === 0 || section.settings.some((s) => isVisible(s.id));
  }

  protected headingId(section: SettingsSection): string {
    return `settings-section-heading-${section.id}`;
  }
}
