import { A11yModule } from "@angular/cdk/a11y";
import { ChangeDetectionStrategy, Component, input, ViewEncapsulation } from "@angular/core";

/**
 * Internal base component for shared popover container and styles
 */
@Component({
  selector: "bit-popover-base",
  imports: [A11yModule],
  templateUrl: "./popover-base.component.html",
  // Unencapsulated because the arrow's placement classes (`bit-popover-right` etc.) are set on the
  // CDK overlay pane, outside this component's view.
  styleUrl: "./popover.component.css",
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PopoverBaseComponent {
  /**
   * Screen-reader-accessible name for the popover dialog.
   */
  readonly accessibleName = input.required<string>();
}
