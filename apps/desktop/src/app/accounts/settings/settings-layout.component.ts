import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  inject,
  signal,
} from "@angular/core";
import { ActivatedRoute, Router, RouterOutlet } from "@angular/router";

import { safeProvider } from "@bitwarden/ui-common";

import { settingsRowId } from "./definitions/setting-definition";
import {
  SETTINGS_SEARCH_ENTRIES,
  SettingsStateService,
} from "./definitions/settings-state.service";
import {
  SETTINGS_ROW_WAIT_MS,
  clearSettingsRowHighlight,
  revealSettingsRow,
  waitForElement,
} from "./search/reveal-settings-row";
import { SettingsSearchRefresh } from "./search/settings-search-refresh";
import { SettingsSearchSelection } from "./search/settings-search.component";
import { collectSettingsSearch } from "./search/settings-search.registry";
import { SettingsPageComponent } from "./settings-page.component";
import { SETTINGS_PAGES, SETTINGS_PAGE_ROUTE_DATA_KEY, SettingsPage } from "./settings-pages";

/**
 * The Settings view: holds the settings state shared by its pages, shows the current page, and
 * opens the search results the pages report.
 */
@Component({
  template: `<router-outlet (activate)="onActivate($event)" />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    safeProvider(SettingsSearchRefresh),
    safeProvider(SettingsStateService),
    safeProvider({
      provide: SETTINGS_SEARCH_ENTRIES,
      useValue: collectSettingsSearch(SETTINGS_PAGES),
    }),
  ],
  imports: [RouterOutlet],
})
export class SettingsLayoutComponent {
  private readonly injector = inject(Injector);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly page = signal<SettingsPageComponent | undefined>(undefined);

  /** Search moves focus to the chosen row itself, so its page switch must not focus the page. */
  private readonly searchNavigation = signal(false);

  constructor() {
    // Cancels a pending search-result highlight timer when the settings view closes.
    inject(DestroyRef).onDestroy(clearSettingsRowHighlight);
  }

  protected onActivate(page: SettingsPageComponent) {
    const previousPage = this.page();
    this.page.set(page);
    page.searchSelected.subscribe((selection) => void this.openSearchResult(selection));
    // Focus moves to the new page on a page switch, but stays where it was when Settings opens.
    if (previousPage !== undefined && !this.searchNavigation()) {
      afterNextRender(() => page.focus(), { injector: this.injector });
    }
  }

  /** Opens the result's page and reveals its row, once the page has loaded the row. */
  private async openSearchResult({ entry, viaKeyboard }: SettingsSearchSelection) {
    const shownPage = this.route.firstChild?.snapshot.data[SETTINGS_PAGE_ROUTE_DATA_KEY] as
      SettingsPage | undefined;
    if (entry.page !== shownPage?.id) {
      this.searchNavigation.set(true);
      try {
        await this.router.navigate([entry.page], { relativeTo: this.route, replaceUrl: true });
      } finally {
        this.searchNavigation.set(false);
      }
    }
    const row = await waitForElement(settingsRowId(entry.id), SETTINGS_ROW_WAIT_MS);
    if (row == null) {
      this.page()?.focus();
    } else {
      revealSettingsRow(row, viaKeyboard);
    }
  }
}
