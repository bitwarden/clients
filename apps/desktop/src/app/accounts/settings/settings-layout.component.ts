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
import { toSignal } from "@angular/core/rxjs-interop";
import {
  ActivatedRoute,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from "@angular/router";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  IconButtonModule,
  IconModule,
  PageComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopHeaderComponent } from "../../layout/header/desktop-header.component";

import { clearSettingsRowHighlight, revealSettingsRow } from "./search/reveal-settings-row";
import { SettingsSearchStateService } from "./search/settings-search-state.service";
import {
  SettingsSearchComponent,
  SettingsSearchSelection,
} from "./search/settings-search.component";
import {
  SETTINGS_PAGE_GROUPS,
  SETTINGS_PAGE_ROUTE_DATA_KEY,
  SETTINGS_PAGES,
  SettingsPageId,
  getSettingsPage,
} from "./settings-pages";

/** The Settings view: the search box, the page nav and the heading of the page shown below it. */
@Component({
  templateUrl: "settings-layout.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [SettingsSearchStateService],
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
  private readonly accountService = inject(AccountService);
  private readonly injector = inject(Injector);
  private readonly location = inject(Location);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly searchState = inject(SettingsSearchStateService);

  protected readonly navGroups = Object.values(SETTINGS_PAGE_GROUPS).map((group) => ({
    ...group,
    pages: SETTINGS_PAGES.filter((page) => page.group === group.id),
  }));

  protected readonly page = signal<SettingsPageId | undefined>(undefined);
  protected readonly pageInfo = computed(() => {
    const id = this.page();
    return id ? getSettingsPage(id) : undefined;
  });
  private readonly heading = viewChild<ElementRef<HTMLElement>>("heading");

  private readonly activeAccount = toSignal(this.accountService.activeAccount$);
  protected readonly currentUserEmail = computed(() => this.activeAccount()?.email);

  /** True when an earlier in-app navigation exists, so history.back() stays inside the app. */
  private readonly cameFromApp = !!this.router.currentNavigation()?.previousNavigation;

  /** Runs once the next page has been shown, to move focus into it. */
  private readonly focusOnActivate = signal<(() => void) | undefined>(undefined);

  constructor() {
    void this.searchState.refresh();
    // Cancels a pending search-result highlight timer when the settings view closes.
    inject(DestroyRef).onDestroy(clearSettingsRowHighlight);
  }

  protected onActivate() {
    this.page.set(this.route.firstChild?.snapshot.data[SETTINGS_PAGE_ROUTE_DATA_KEY]);
    const focus = this.focusOnActivate();
    this.focusOnActivate.set(undefined);
    if (focus) {
      afterNextRender(focus, { injector: this.injector });
    }
  }

  protected onNavClick(id: SettingsPageId) {
    this.focusAfterShowing(id, () => this.focusHeading());
  }

  protected async onSearchSelected({ entry, viaKeyboard }: SettingsSearchSelection) {
    this.focusAfterShowing(entry.page, () => {
      if (!revealSettingsRow(entry.rowId, viaKeyboard)) {
        this.focusHeading();
      }
    });
    await this.router.navigate([entry.page], { relativeTo: this.route, replaceUrl: true });
  }

  protected async close() {
    if (this.cameFromApp) {
      this.location.back();
    } else {
      await this.router.navigate(["/vault"]);
    }
  }

  private focusAfterShowing(id: SettingsPageId, focus: () => void) {
    if (id === this.page()) {
      afterNextRender(focus, { injector: this.injector });
    } else {
      this.focusOnActivate.set(focus);
    }
  }

  private focusHeading() {
    this.heading()?.nativeElement.focus();
  }
}
