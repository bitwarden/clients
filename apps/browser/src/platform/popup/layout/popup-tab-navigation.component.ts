import { ChangeDetectionStrategy, Component } from "@angular/core";

import { BottomNavigationComponent } from "@bitwarden/components";

/**
 * Scrollable page region with a bottom navigation footer. Project `bit-bottom-nav-item`
 * children for the footer; everything else renders in the scroll region.
 */
@Component({
  selector: "popup-tab-navigation",
  templateUrl: "popup-tab-navigation.component.html",
  imports: [BottomNavigationComponent],
  host: {
    class: "tw-size-full tw-flex tw-flex-col",
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PopupTabNavigationComponent {}
