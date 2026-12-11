import { Directive, input } from "@angular/core";

export type DialogHeaderImageSize = "short" | "tall";

/**
 * Replaces the dialog header with an image, `bit-svg`, or custom content in a fixed-height frame.
 * Images and SVGs fill the height without distorting and are cropped evenly from the centre.
 */
@Directive({
  selector: "[bitDialogHeaderImage]",
  host: {
    // object-fit doesn't apply to inline SVG, so bit-svg's svg is sized to the frame height instead.
    class:
      "tw-size-full tw-object-cover tw-object-center [&>svg]:tw-h-full [&>svg]:tw-w-auto [&>svg]:tw-max-w-none [&>svg]:tw-shrink-0",
  },
})
export class DialogHeaderImageDirective {
  /** Frame height: `short` is 144px, `tall` is 256px. */
  readonly size = input<DialogHeaderImageSize, DialogHeaderImageSize | "">("short", {
    alias: "bitDialogHeaderImage",
    transform: (value) => value || "short",
  });
}
