import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { ActivatedRoute, RouterOutlet } from "@angular/router";

import { BreadcrumbsModule, PageComponent } from "@bitwarden/components";
import { I18nPipe, safeProvider } from "@bitwarden/ui-common";

import { DesktopHeaderComponent } from "../../layout/header/desktop-header.component";

import { SETTINGS_SECTIONS, SettingsStateService } from "./definitions/settings-state.service";
import {
  SETTINGS_PAGES,
  SETTINGS_PAGE_ROUTE_DATA_KEY,
  SettingsPageId,
  getSettingsPage,
} from "./settings-pages";

/** The Settings view: breadcrumbs in the header, and the settings page below. */
@Component({
  templateUrl: "settings-layout.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    safeProvider(SettingsStateService),
    safeProvider({
      provide: SETTINGS_SECTIONS,
      useValue: SETTINGS_PAGES.flatMap((page) => page.sections),
    }),
  ],
  imports: [BreadcrumbsModule, DesktopHeaderComponent, I18nPipe, PageComponent, RouterOutlet],
})
export class SettingsLayoutComponent {
  private readonly injector = inject(Injector);
  private readonly route = inject(ActivatedRoute);

  protected readonly pages = SETTINGS_PAGES;
  protected readonly page = signal<SettingsPageId | undefined>(undefined);
  protected readonly pageInfo = computed(() => {
    const id = this.page();
    return id ? getSettingsPage(id) : undefined;
  });
  private readonly pageContent = viewChild.required<ElementRef<HTMLElement>>("pageContent");

  protected onActivate() {
    const previousPage = this.page();
    this.page.set(this.route.firstChild?.snapshot.data[SETTINGS_PAGE_ROUTE_DATA_KEY]);
    // No previous page means Settings just opened, so focus stays where it was.
    if (previousPage !== undefined) {
      afterNextRender(() => this.pageContent().nativeElement.focus(), { injector: this.injector });
    }
  }
}
