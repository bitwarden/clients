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

## Content

### Every popover

- Always set a `title`, one or two lines long, in sentence case.
- Keep the body to one to three lines.
- If a standard popover has a button, label it "Got it", "OK" or "Close".

### Coachmarks

- Keep the content simple.
- Show a step counter written as "1 of 4".
- Always include Back, Next and close actions, so users can leave the walkthrough at any time.
- Label the buttons "Back" and "Next" on middle steps, and "Back" and "Close" on the last step.
- [confirm: draft] Start the body with what the user can do, not the feature's name.

## Accessibility

The popover handles Esc, the close button and focus: when it opens, focus moves to its title.
`bitPopoverTriggerFor` sets `aria-expanded`.
What you're responsible for:

- **An accessible name on the trigger.** An icon-only trigger, such as the question icon, needs a
  label, for example with `appA11yTitle`.
- **A title.** Set `title`. Focus lands on it when the popover opens, so it's what screen readers
  announce first.
- **Coachmarks opened from code.** `PopoverService.open` moves focus into the popover and traps it
  there, like a trigger does. [confirm: is that right for a coachmark that opens without user
  action?]

## Why

### Anchors come from component APIs, not the DOM

A selector or `data-*` attribute couples feature code to another component's markup, which can
change at any time with nothing to warn you. It also needs timing guesses, because the element may
not be rendered yet. An exposed signal is typed, follows the element as it appears and disappears,
and `PopoverService` already waits for it. Raise it if exposing the element would put
feature-specific details in a library component.
