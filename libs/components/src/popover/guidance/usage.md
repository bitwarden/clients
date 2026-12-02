## Usage

A popover is an overlay anchored to an element. It holds longer text, links or other interactive
content, and stays open until the user presses Esc, the close button, a button inside it that closes
it, or clicks outside it.

The main use is in-app help: an icon button with a question icon opens a popover explaining the
interaction or page. Popovers also power coachmarks and guided tours, using `spotlight`.

### When not to use it

- **Short text on hover or focus:** use `bitTooltip`.
- **A list of actions:** use `bitMenu`.
- **A task the user has to finish or cancel:** use a dialog.

### Opening a popover

Pick by what opens it:

- **The user clicks an element:** `[bitPopoverTriggerFor]` on that element. It toggles on click and
  sets `aria-expanded`.
- **Your code decides, and you render the target element:** `[bitPopoverAnchorFor]` with
  `[(popoverOpen)]` on that element.
- **Your code decides, and another component renders the target:** `PopoverService.open`. See
  [Anchoring](#anchoring) (`anchoring.md`).

Set `[popoverOpen]="true"` on a trigger to open it when the page loads.

### Position

The popover tries a list of default positions in order, starting with `right-start`, and uses the
first that fits the viewport. It re-checks when the window resizes. Set `position` (for example
`above-end`) to choose the first position to try; if that stops fitting, it falls back to the
defaults. The full list is in `default-positions.ts`.

### Spotlight

`[spotlight]="true"` dims the page around the anchor, for guided tours. Only one spotlight shows at a
time: opening a second closes the first.

Clicking outside a spotlight popover or pressing Esc doesn't close it; its close button and your own
buttons do. For a coachmark without `spotlight`, set `closeOnBackdropClick` to `false` so a click
outside doesn't end the walkthrough.

### Spacing

The popover adds even spacing above and below its content. If the last element inside has its own
bottom margin, remove it.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001403-2367)
