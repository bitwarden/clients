## Usage

Use tabs to split content that belongs to the same context but doesn't need to be seen at the same
time, such as categories, views or settings within one page, panel or dialog. Don't use tabs for
content users need to compare side by side; keep both sections visible instead.

Use 2 to 8 tabs. For more, use another navigation pattern such as a side nav or a menu.

Tabs are horizontal. Vertical tabs, for space-constrained contexts or a tab list in a side panel,
are designed, not built yet.

### Content or navigation tabs

Both look the same.

- **Content tabs** (`bit-tab-group` with `bit-tab`): switch content on the current page. Each tab is
  a `<button>`.
- **Navigation tabs** (`bit-tab-nav-bar` with `bit-tab-link`): each tab is a link to a route.

### Icons and counts

Add a leading icon with `startIcon`, a trailing icon with `endIcon`, and a count with `berryValue`.

### Overflow

Tabs that don't fit move into a "More" tab at the end, which opens a menu of the hidden tabs and
shows how many there are. Picking a hidden tab moves it in front of "More". Labels only truncate when
even the first tab alone doesn't fit. Design specifies that labels never truncate; the component
doesn't do this yet.

### Keeping tab content alive

Hidden tab content is removed from the DOM. Set `preserveContent` to keep it, for example so audio or
video doesn't restart when the user switches back.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001025-289)

## Content

- Keep labels short and scannable: one or two words.
- Say what the panel contains.
- Use sentence case.
- Pair icons with a text label. Use an icon alone only when its meaning is universally understood.

## Accessibility

Content tabs follow the
[ARIA tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) and navigation tabs render a
`<nav>` of links, with keyboard support built in. What you're responsible for:

- **A group label.** Set `label` on `bit-tab-group` or `bit-tab-nav-bar` so screen readers can tell
  tab sets apart. It becomes the tab list's or nav's `aria-label`, and is empty by default.
