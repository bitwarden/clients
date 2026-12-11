import { Location } from "@angular/common";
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
import {
  ActivatedRoute,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from "@angular/router";

import {
  IconButtonModule,
  IconModule,
  PageComponent,
  TypographyModule,
} from "@bitwarden/components";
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
  SETTINGS_PAGE_GROUPS,
  SETTINGS_PAGE_ROUTE_DATA_KEY,
  SettingsPageId,
  getSettingsPage,
} from "./settings-pages";

/** The Settings view: the search box, the page nav and the heading of the page shown below it. */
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
    DesktopHeaderComponent,
    I18nPipe,
    IconButtonModule,
    IconModule,
    PageComponent,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    SettingsSearchComponent,
    TypographyModule,
  ],
})
export class SettingsLayoutComponent {
  private readonly injector = inject(Injector);
  private readonly location = inject(Location);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly searchState = inject(SettingsStateService);
  protected readonly searchRefresh = inject(SettingsSearchRefresh);

  protected readonly navGroups = SETTINGS_PAGE_GROUPS.map((group) => ({
    ...group,
    sublabel: group.sublabel?.(),
  }));

  protected readonly page = signal<SettingsPageId | undefined>(undefined);
  protected readonly pageInfo = computed(() => {
    const id = this.page();
    return id ? getSettingsPage(id) : undefined;
  });
  private readonly heading = viewChild<ElementRef<HTMLElement>>("heading");

  /** True when an earlier in-app navigation exists, so history.back() stays inside the app. */
  private readonly cameFromApp = !!this.router.currentNavigation()?.previousNavigation;

  /** Whether to focus the heading once the next page has been shown. */
  private readonly focusHeadingOnActivate = signal(false);

  constructor() {
    // Cancels a pending search-result highlight timer when the settings view closes.
    inject(DestroyRef).onDestroy(clearSettingsRowHighlight);
  }

  protected onActivate() {
    this.page.set(this.route.firstChild?.snapshot.data[SETTINGS_PAGE_ROUTE_DATA_KEY]);
    if (this.focusHeadingOnActivate()) {
      this.focusHeadingOnActivate.set(false);
      this.focusHeadingAfterRender();
    }
  }

  protected onNavClick(id: SettingsPageId) {
    if (id === this.page()) {
      this.focusHeadingAfterRender();
    } else {
      this.focusHeadingOnActivate.set(true);
    }
  }

  /** Opens the result's page and reveals its row, once the page has loaded the row. */
  protected async onSearchSelected({ entry, viaKeyboard }: SettingsSearchSelection) {
    if (entry.page !== this.page()) {
      await this.router.navigate([entry.page], { relativeTo: this.route, replaceUrl: true });
    }
    const rowId = settingsRowId(entry.id);
    const row = await waitForElement(rowId, SETTINGS_ROW_WAIT_MS);
    if (row == null || !revealSettingsRow(rowId, viaKeyboard)) {
      this.focusHeading();
    }
  }

  protected async close() {
    if (this.cameFromApp) {
      this.location.back();
    } else {
      await this.router.navigate(["/vault"]);
    }
  }

  private focusHeadingAfterRender() {
    afterNextRender(() => this.focusHeading(), { injector: this.injector });
  }

  private focusHeading() {
    this.heading()?.nativeElement.focus();
  }
}
