import { ChangeDetectionStrategy, Component } from "@angular/core";

/**
 * Footer navigation for narrow layouts. Project `bit-bottom-nav-item` children.
 */
@Component({
  selector: "bit-bottom-navigation",
  templateUrl: "bottom-navigation.component.html",
  host: {
    class: "tw-block",
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BottomNavigationComponent {}
