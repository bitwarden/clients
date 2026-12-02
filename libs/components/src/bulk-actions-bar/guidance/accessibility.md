## Accessibility

The bar is a labeled toolbar with arrow-key navigation, announces count changes, and hides itself
from assistive technology when nothing is selected. <kbd>Cmd+B</kbd> (Mac) or <kbd>Ctrl+B</kbd>
(Windows/Linux) moves focus into the bar and back. What you're responsible for:

- **Keep it mounted.** Don't wrap the bar in `@if`. It slides away when `selectedCount` is 0 but
  stays in the DOM, so screen readers can announce "Selection cleared".
- **Labels.** Give every action a `label`; it's the accessible name when only the icon shows.
