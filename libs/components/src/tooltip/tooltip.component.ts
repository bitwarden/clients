import { CommonModule } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  InjectionToken,
  Signal,
  TemplateRef,
  viewChild,
  ViewEncapsulation,
} from "@angular/core";

import { TooltipPosition } from "./tooltip-positions";

type TooltipData = {
  content: Signal<string>;
  isVisible: Signal<boolean>;
  tooltipPosition: Signal<TooltipPosition>;
  id: Signal<string>;
};

export const TOOLTIP_DATA = new InjectionToken<TooltipData>("TOOLTIP_DATA");

/**
 * tooltip component used internally by the tooltip.directive. Not meant to be used explicitly
 */
@Component({
  selector: "bit-tooltip",
  // Unencapsulated because the arrow placement classes (`bit-tooltip-above-center` etc.) and the
  // `:has()` rule target the CDK overlay pane, outside this component's view.
  styleUrl: "./tooltip.component.css",
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./tooltip.component.html",
  imports: [CommonModule],
})
export class TooltipComponent {
  readonly templateRef = viewChild.required(TemplateRef);

  readonly tooltipData = inject<TooltipData>(TOOLTIP_DATA);
}
