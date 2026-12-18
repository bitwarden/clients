import { Directive } from "@angular/core";

/**
 * The surface shared by `bit-menu` and the `bit-search` combobox panel: rounded corners, border,
 * background and shadow. Each consumer sets its own display, padding and overflow.
 * @internal
 */
@Directive({
  selector: "[bitDropdownPanel]",
  host: {
    class:
      "tw-rounded-xl tw-border tw-border-solid tw-border-border-light tw-bg-bg-primary tw-bg-clip-padding tw-shadow-lg",
  },
})
export class DropdownPanelDirective {}
