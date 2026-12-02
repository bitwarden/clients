## Accessibility

Content tabs follow the
[ARIA tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) and navigation tabs render a
`<nav>` of links, with keyboard support built in. What you're responsible for:

- **A group label.** Set `label` on `bit-tab-group` or `bit-tab-nav-bar` so screen readers can tell
  tab sets apart. It becomes the tab list's or nav's `aria-label`, and is empty by default.
