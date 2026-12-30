import { NgComponentOutlet } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  output,
  viewChild,
} from "@angular/core";
import { ActivatedRoute } from "@angular/router";

import {
  BreadcrumbsModule,
  PageComponent,
  SectionComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopHeaderComponent } from "../../layout/header/desktop-header.component";

import { SettingsSection } from "./definitions/setting-definition";
import { SettingsStateService } from "./definitions/settings-state.service";
import { SettingsSearchRefresh } from "./search/settings-search-refresh";
import {
  SettingsSearchComponent,
  SettingsSearchSelection,
} from "./search/settings-search.component";
import { SETTINGS_PAGE_ROUTE_DATA_KEY, SettingsPage } from "./settings-pages";

/**
 * A settings page, named in the route data: breadcrumbs and search in the header, then the page's
 * sections, each as its heading and then its component. A section is hidden when none of its
 * settings are shown.
 */
@Component({
  templateUrl: "settings-page.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BreadcrumbsModule,
    DesktopHeaderComponent,
    I18nPipe,
    NgComponentOutlet,
    PageComponent,
    SectionComponent,
    SettingsSearchComponent,
    TypographyModule,
  ],
})
export class SettingsPageComponent {
  protected readonly settingsState = inject(SettingsStateService);
  protected readonly searchRefresh = inject(SettingsSearchRefresh);
  private readonly pageContent = viewChild.required<ElementRef<HTMLElement>>("pageContent");

  protected readonly page = inject(ActivatedRoute).snapshot.data[
    SETTINGS_PAGE_ROUTE_DATA_KEY
  ] as SettingsPage;

  /** Emits the search result the user chooses. The settings layout opens it. */
  readonly searchSelected = output<SettingsSearchSelection>();

  protected readonly shownSections = computed(() => {
    const isVisible = this.settingsState.isVisible();
    return this.page.sections.filter((section) =>
      Object.values(section.settings).some((s) => isVisible(s.id)),
    );
  });

  /** Moves focus to the page's content. */
  focus() {
    this.pageContent().nativeElement.focus();
  }

  protected headingId(section: SettingsSection): string {
    return `settings-section-heading-${section.id}`;
  }
}
