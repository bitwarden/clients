import { NgComponentOutlet } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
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
import { SETTINGS_PAGE_ROUTE_DATA_KEY, SettingsPage } from "./settings-pages";

/**
 * A settings page, named in the route data: breadcrumbs in the header, then the page's sections,
 * each as its heading and then its component. A section is hidden when none of its settings are
 * shown.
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
    TypographyModule,
  ],
})
export class SettingsPageComponent {
  private readonly settingsState = inject(SettingsStateService);
  private readonly pageContent = viewChild.required<ElementRef<HTMLElement>>("pageContent");

  protected readonly page = inject(ActivatedRoute).snapshot.data[
    SETTINGS_PAGE_ROUTE_DATA_KEY
  ] as SettingsPage;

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
