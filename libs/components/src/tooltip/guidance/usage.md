## Usage

Add the `bitTooltip` directive to an element to show a short hint on hover and keyboard focus. Don't
use `TooltipComponent` on its own.

Icon buttons show their `label` (or `title`) as a tooltip automatically; you don't need to add one.

Tooltips don't open on touch, so never put information the user needs only in a tooltip. [confirm:
for longer or interactive content, use a popover.]

Set `tooltipPosition` to place it; it moves to another position if there isn't room.
