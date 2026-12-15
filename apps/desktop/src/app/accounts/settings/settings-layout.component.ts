import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  inject,
  signal,
} from "@angular/core";
import { RouterOutlet } from "@angular/router";

import { safeProvider } from "@bitwarden/ui-common";

import { SETTINGS_SECTIONS, SettingsStateService } from "./definitions/settings-state.service";
import { SettingsPageComponent } from "./settings-page.component";
import { SETTINGS_PAGES } from "./settings-pages";

/** The Settings view: holds the settings state shared by its pages, and shows the current page. */
@Component({
  template: `<router-outlet (activate)="onActivate($event)" />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    safeProvider(SettingsStateService),
    safeProvider({
      provide: SETTINGS_SECTIONS,
      useValue: SETTINGS_PAGES.flatMap((page) => page.sections),
    }),
  ],
  imports: [RouterOutlet],
})
export class SettingsLayoutComponent {
  private readonly injector = inject(Injector);
  private readonly hasShownPage = signal(false);

  protected onActivate(page: SettingsPageComponent) {
    // Focus moves to the new page on a page switch, but stays where it was when Settings opens.
    if (this.hasShownPage()) {
      afterNextRender(() => page.focus(), { injector: this.injector });
    }
    this.hasShownPage.set(true);
  }
}
