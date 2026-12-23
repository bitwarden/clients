## Usage

Add the `bitTooltip` directive to an element to show a short hint on hover and keyboard focus. Don't
use `TooltipComponent` on its own.

Use a tooltip for brief, helpful context on an element that may not explain itself, such as an icon
button, truncated text, or a form field with specific requirements.

Icon buttons show their `label` (or `title`) as a tooltip automatically; you don't need to add one.

Tooltips don't open on touch, so never put information the user needs to complete a task only in a
tooltip; show it inline instead. If the content runs past 4 lines, use a popover, an inline hint or
a "show all" pattern. Don't put links or buttons in a tooltip; not all users can reach them.

Keep the default position, above the element. Set `tooltipPosition` to below, left or right only when
the tooltip would otherwise be cut off by the viewport edge or cover nearby content. It also moves
to another position on its own if there isn't room.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002257-55503)

## Content

- Keep it concise: ideally one short phrase or sentence of no more than 10 words.
- Use sentence case. Leave off trailing punctuation unless the text is a full sentence.
- Don't restate the element's label. Only add information that helps the user understand it.

## Accessibility

The tooltip opens on keyboard focus as well as hover. What you're responsible for:

- **Describing the host.** The tooltip isn't linked to its host by default. Set
  `addTooltipToDescribedby` to add it to the host's `aria-describedby` only when the tooltip is
  extra, non-essential context. Skip it when the host's label already says the same thing, or screen
  readers will repeat it.
