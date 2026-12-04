import { ChangeDetectionStrategy, Component } from "@angular/core";

/**
 * Scrollable page region with an optional footer. Project a `bit-bottom-navigation` for the
 * footer; everything else renders in the scroll region.
 */
@Component({
  selector: "popup-tab-navigation",
  templateUrl: "popup-tab-navigation.component.html",
  host: {
    class: "tw-size-full tw-flex tw-flex-col",
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PopupTabNavigationComponent {}
