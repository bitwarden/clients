import { Location } from "@angular/common";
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

import { SETTINGS_SECTIONS, SettingsStateService } from "./definitions/settings-state.service";
import {
  SETTINGS_PAGES,
  SETTINGS_PAGE_GROUPS,
  SETTINGS_PAGE_ROUTE_DATA_KEY,
  SettingsPageId,
  getSettingsPage,
} from "./settings-pages";

/** The Settings view: the page nav and the heading of the page shown below it. */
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
  imports: [
    DesktopHeaderComponent,
    I18nPipe,
    IconButtonModule,
    IconModule,
    PageComponent,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    TypographyModule,
  ],
})
export class SettingsLayoutComponent {
  private readonly injector = inject(Injector);
  private readonly location = inject(Location);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly navGroups = SETTINGS_PAGE_GROUPS;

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

  protected async close() {
    if (this.cameFromApp) {
      this.location.back();
    } else {
      await this.router.navigate(["/vault"]);
    }
  }

  private focusHeadingAfterRender() {
    afterNextRender(() => this.heading()?.nativeElement.focus(), { injector: this.injector });
  }
}
