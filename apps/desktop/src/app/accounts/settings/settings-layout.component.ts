import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { ActivatedRoute, Router, RouterOutlet } from "@angular/router";

import { BreadcrumbsModule, PageComponent } from "@bitwarden/components";
import { I18nPipe, safeProvider } from "@bitwarden/ui-common";

import { DesktopHeaderComponent } from "../../layout/header/desktop-header.component";

import { settingsRowId } from "./definitions/setting-definition";
import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsStateService,
} from "./definitions/settings-state.service";
import {
  SETTINGS_ROW_WAIT_MS,
  clearSettingsRowHighlight,
  revealSettingsRow,
  waitForElement,
} from "./search/reveal-settings-row";
import { SettingsSearchRefresh } from "./search/settings-search-refresh";
import {
  SettingsSearchComponent,
  SettingsSearchSelection,
} from "./search/settings-search.component";
import { collectSettingsSearch } from "./search/settings-search.registry";
import {
  SETTINGS_PAGES,
  SETTINGS_PAGE_ROUTE_DATA_KEY,
  SettingsPageId,
  getSettingsPage,
} from "./settings-pages";

/** The Settings view: breadcrumbs and search in the header, and the settings page below. */
@Component({
  templateUrl: "settings-layout.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    safeProvider(SettingsSearchRefresh),
    safeProvider(SettingsStateService),
    safeProvider({
      provide: SETTINGS_SEARCH_SECTIONS,
      useValue: collectSettingsSearch(SETTINGS_PAGES),
    }),
  ],
  imports: [
    BreadcrumbsModule,
    DesktopHeaderComponent,
    I18nPipe,
    PageComponent,
    RouterOutlet,
    SettingsSearchComponent,
  ],
})
export class SettingsLayoutComponent {
  private readonly injector = inject(Injector);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly settingsState = inject(SettingsStateService);
  protected readonly searchRefresh = inject(SettingsSearchRefresh);

  protected readonly pages = SETTINGS_PAGES;
  protected readonly page = signal<SettingsPageId | undefined>(undefined);
  protected readonly pageInfo = computed(() => {
    const id = this.page();
    return id ? getSettingsPage(id) : undefined;
  });
  private readonly pageContent = viewChild.required<ElementRef<HTMLElement>>("pageContent");

  /** Search moves focus to the chosen row itself, so its page switch must not focus the page. */
  private readonly searchNavigation = signal(false);

  constructor() {
    // Cancels a pending search-result highlight timer when the settings view closes.
    inject(DestroyRef).onDestroy(clearSettingsRowHighlight);
  }

  protected onActivate() {
    const previousPage = this.page();
    this.page.set(this.route.firstChild?.snapshot.data[SETTINGS_PAGE_ROUTE_DATA_KEY]);
    // No previous page means Settings just opened, so focus stays where it was.
    if (previousPage !== undefined && !this.searchNavigation()) {
      this.focusPageAfterRender();
    }
  }

  /** Opens the result's page and reveals its row, once the page has loaded the row. */
  protected async onSearchSelected({ entry, viaKeyboard }: SettingsSearchSelection) {
    if (entry.page !== this.page()) {
      this.searchNavigation.set(true);
      try {
        await this.router.navigate([entry.page], { relativeTo: this.route, replaceUrl: true });
      } finally {
        this.searchNavigation.set(false);
      }
    }
    const row = await waitForElement(settingsRowId(entry.id), SETTINGS_ROW_WAIT_MS);
    if (row == null) {
      this.focusPage();
    } else {
      revealSettingsRow(row, viaKeyboard);
    }
  }

  private focusPageAfterRender() {
    afterNextRender(() => this.focusPage(), { injector: this.injector });
  }

  private focusPage() {
    this.pageContent().nativeElement.focus();
  }
}
