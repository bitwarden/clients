import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { Router } from "@angular/router";

import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { NavigationModule } from "@bitwarden/components";
import { SendListFiltersService } from "@bitwarden/send-ui";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * Navigation component that renders the Send item in the sidebar.
 * Selecting it clears the Send type filter (shows all sends) and navigates to /send.
 */
@Component({
  selector: "app-send-filters-nav",
  templateUrl: "./send-filters-nav.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NavigationModule, I18nPipe],
})
export class SendFiltersNavComponent {
  private readonly filtersService = inject(SendListFiltersService);
  private readonly router = inject(Router);

  // Update send filter and navigate to /send (only if not already there - send-v2 component reacts to filter changes)
  protected async selectTypeAndNavigate(type?: SendType): Promise<void> {
    this.filtersService.filterForm.patchValue({ sendType: type !== undefined ? type : null });

    if (!this.router.url.includes("/send")) {
      await this.router.navigate(["/send"]);
    }
  }
}
