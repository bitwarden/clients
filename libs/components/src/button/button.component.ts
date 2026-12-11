import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
} from "@angular/core";

import { AriaDisableDirective } from "../a11y";
import { BaseButtonDirective } from "../shared/base-button.directive";
import { ButtonLikeAbstraction } from "../shared/button-like.abstraction";
import { BitwardenIcon } from "../shared/icon";
import { SpinnerComponent, SpinnerSize } from "../spinner";
import { ariaDisableElement } from "../utils";

export type ButtonSize = "default" | "small" | "large";

@Component({
  selector: "button[bitButton], a[bitButton]",
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "button.component.html",
  providers: [{ provide: ButtonLikeAbstraction, useExisting: ButtonComponent }],
  imports: [SpinnerComponent],
  host: {
    "[class]": "classList()",
  },
  hostDirectives: [
    AriaDisableDirective,
    {
      directive: BaseButtonDirective,
      inputs: ["loading", "disabled", "buttonType", "block", "instantSpinner"],
    },
  ],
})
export class ButtonComponent implements ButtonLikeAbstraction {
  private readonly baseButton = inject(BaseButtonDirective);
  private readonly el = inject(ElementRef<HTMLButtonElement>);

  // Expose loading and disabled from base directive for ButtonLikeAbstraction
  readonly loading = this.baseButton.loading;
  readonly disabled = this.baseButton.disabled;

  /**
   * Bitwarden icon displayed **before** the button label.
   * Spacing between the icon and label is handled automatically.
   */
  readonly startIcon = input<BitwardenIcon | undefined>(undefined);

  /**
   * Bitwarden icon (`bwi-*`) displayed **after** the button label.
   * Spacing between the label and icon is handled automatically.
   */
  readonly endIcon = input<BitwardenIcon | undefined>(undefined);
  readonly size = model<ButtonSize>("default");

  readonly startIconClasses = computed(() => {
    return ["bwi", this.startIcon()];
  });

  readonly endIconClasses = computed(() => {
    return ["bwi", this.endIcon()];
  });

  protected readonly spinnerSize = computed<SpinnerSize>(() =>
    this.size() === "small" ? "sm" : "md",
  );

  protected readonly showLoadingStyle = this.baseButton.showLoadingStyle;
  protected readonly disabledAttr = this.baseButton.disabledAttr;

  protected readonly classList = computed(() => {
    const classes: string[] = [];

    // Add border-radius style
    classes.push("tw-relative", "tw-rounded-xl");

    // Add block/inline styles
    if (this.baseButton.block()) {
      classes.push("tw-w-full", "tw-block");
    } else {
      classes.push("tw-inline-block");
    }

    // Add size styles (color and disabled styles are applied by BaseButtonDirective)
    classes.push(...getButtonSizeStyles(this.size()));

    return classes.join(" ");
  });

  constructor() {
    ariaDisableElement(this.el.nativeElement, this.baseButton.disabledAttr);
  }
}

const getButtonSizeStyles = (size: ButtonSize): string[] => {
  const buttonSizeStyles: Record<ButtonSize, string[]> = {
    // 1px to account for 1px border. This ensures the overall size of the button remains consistent with icon buttons
    small: [
      "tw-pt-[calc(theme(spacing.2)_-_1px)]",
      "tw-pb-[calc(theme(spacing.2)_-_1px)]",
      "tw-px-3",
      "tw-text-xs/4",
    ],
    // 625rem = spacing2.5. I could not use the value directly in the calc
    default: [
      "tw-pt-[calc(0.625rem_-_1px)]",
      "tw-pb-[calc(0.625rem_-_1px)]",
      "tw-px-4",
      "tw-text-sm/5",
    ],
    large: [
      "tw-pt-[calc(theme(spacing.3)_-_1px)]",
      "tw-pb-[calc(theme(spacing.3)_-_1px)]",
      "tw-px-4",
      "tw-text-base/6",
    ],
  };

  return buttonSizeStyles[size] || buttonSizeStyles.default;
};
