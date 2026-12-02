## Usage

Use tabs to split content that belongs to the same context but doesn't need to be seen at the same
time, such as categories, views or settings within one page, panel or dialog. Don't use tabs for
content users need to compare side by side; keep both sections visible instead.

Use 2 to 8 tabs. For more, use another navigation pattern such as a side nav or a menu.

[confirm: the old docs described vertical tabs for side panels, but the component has no vertical
orientation. Is vertical a planned variant, or should that guidance be dropped?]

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
even the first tab alone doesn't fit.

### Keeping tab content alive

Hidden tab content is removed from the DOM. Set `preserveContent` to keep it, for example so audio or
video doesn't restart when the user switches back.
