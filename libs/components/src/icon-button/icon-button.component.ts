import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  model,
  untracked,
} from "@angular/core";

import { AriaDisableDirective } from "../a11y";
import { setA11yTitleAndAriaLabel } from "../a11y/set-a11y-title-and-aria-label";
import { BaseButtonDirective } from "../shared/base-button.directive";
import { ButtonLikeAbstraction, ButtonType } from "../shared/button-like.abstraction";
import { FocusableElement } from "../shared/focusable-element";
import { SpinnerComponent, SpinnerSize } from "../spinner";
import { TooltipDirective } from "../tooltip";
import { ariaDisableElement } from "../utils";

type IconButtonSize = "default" | "xsmall" | "small" | "large";

/**
  * Icon buttons are used when no text accompanies the button. It consists of an icon that may be updated to any icon in the `bwi-font`, a `title` attribute, and an `aria-label` that are added via the `label` input.

  * The most common use of the icon button is in the banner, toast, and modal components as a close button. It can also be found in tables as the 3 dot option menu, or on navigation list items when there are options that need to be collapsed into a menu.

  * Similar to the main button components, spacing between multiple icon buttons should be .5rem.
 */
@Component({
  selector: "button[bitIconButton]:not(button[bitButton])",
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "icon-button.component.html",
  providers: [
    { provide: ButtonLikeAbstraction, useExisting: BitIconButtonComponent },
    { provide: FocusableElement, useExisting: BitIconButtonComponent },
  ],
  imports: [SpinnerComponent],
  host: {
    /**
     * When the `bitIconButton` input is dynamic from a consumer, Angular doesn't put the
     * `bitIconButton` attribute into the DOM. We use the attribute as a css selector in
     * a number of components, so this manual attr binding makes sure that the css selector
     * works when the input is dynamic.
     */
    "[attr.bitIconButton]": "icon()",
    "[class]": "classList()",
  },
  hostDirectives: [
    AriaDisableDirective,
    { directive: TooltipDirective, inputs: ["tooltipPosition", "bitTooltip"] },
    {
      directive: BaseButtonDirective,
      inputs: ["loading", "disabled"],
    },
  ],
})
export class BitIconButtonComponent implements ButtonLikeAbstraction, FocusableElement {
  private readonly baseButton = inject(BaseButtonDirective);
  private readonly elementRef = inject(ElementRef);
  private readonly tooltip = inject(TooltipDirective, { host: true, optional: true });

  readonly icon = model.required<string>({ alias: "bitIconButton" });

  /**
   * label input will be used to set the `aria-label` attributes on the button.
   * This is for accessibility purposes, as it provides a text alternative for the icon button.
   *
   * NOTE: It will also be used to set the content of the tooltip on the button if no `title` is provided.
   */
  readonly label = input<string>();

  readonly buttonType = input<ButtonType>("primaryGhost");

  readonly size = model<IconButtonSize>("default");

  // Expose loading and disabled from base directive for ButtonLikeAbstraction
  readonly loading = this.baseButton.loading;
  readonly disabled = this.baseButton.disabled;

  readonly iconClass = computed(() => [this.icon(), "!tw-m-0"]);

  protected readonly showLoadingStyle = this.baseButton.showLoadingStyle;

  protected readonly classList = computed(() => {
    const classes: string[] = [];

    // Icon-button specific layout styles
    classes.push("tw-relative", "tw-inline-block", "tw-align-middle", "tw-shrink-0");

    // Add icon-button specific size styles (color styles are applied by BaseButtonDirective)
    classes.push(...getIconButtonSizeStyles(this.size()));

    // Add icon-button specific border-radius style
    classes.push(getRadiusStyle(this.size()));

    return classes.join(" ");
  });

  protected readonly spinnerSize = computed<SpinnerSize>(() =>
    this.size() === "small" ? "sm" : "md",
  );

  // Figma insets the berry so it overlaps the icon's corner, not the button's.
  protected readonly berryOffset = computed(() => getBerryOffsetStyles(this.size()));

  getFocusTarget() {
    return this.elementRef.nativeElement;
  }

  constructor() {
    const element = this.elementRef.nativeElement;

    effect(() => this.baseButton.buttonType.set(this.buttonType()));

    ariaDisableElement(element, this.baseButton.disabledAttr);

    const originalTitle = element.getAttribute("title");
    let appliedFromLabel: string | undefined;

    effect(() => {
      setA11yTitleAndAriaLabel({
        element: this.elementRef.nativeElement,
        title: undefined,
        label: this.label(),
      });

      const tooltipContent: string = originalTitle || this.label();
      const current = untracked(() => this.tooltip?.tooltipContent());

      if (tooltipContent && (!current || current === appliedFromLabel)) {
        this.tooltip?.tooltipContent.set(tooltipContent);
        appliedFromLabel = tooltipContent;
      }
    });
  }
}

const getIconButtonSizeStyles = (size: IconButtonSize): string[] => {
  const iconButtonSizes: Record<IconButtonSize, string[]> = {
    xsmall: ["tw-text-xl", "tw-size-6"],
    small: ["tw-text-xl", "tw-size-8"],
    default: ["tw-text-2xl", "tw-size-10"],
    large: ["tw-text-[2rem]", "tw-size-11"],
  };
  return iconButtonSizes[size] || iconButtonSizes.default;
};

const getBerryOffsetStyles = (size: IconButtonSize): string[] => {
  const offsets: Record<IconButtonSize, string[]> = {
    xsmall: ["tw-top-0.5", "tw-end-0.5"],
    small: ["tw-top-1.5", "tw-end-1.5"],
    default: ["tw-top-1", "tw-end-1"],
    large: ["tw-top-1", "tw-end-1"],
  };
  return offsets[size] || offsets.default;
};

const getRadiusStyle = (size: IconButtonSize): string => {
  return size === "xsmall" ? "tw-rounded" : "tw-rounded-xl";
};
