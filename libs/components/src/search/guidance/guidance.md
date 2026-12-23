## Usage

Use `bit-search` to help users find content on a page, list or table by entering keywords or
queries. Bind it with `ngModel` or a form control. Don't use a regular text input in place of a
search field. For a form field that collects data rather than searching, use an input in
`bit-form-field`.

### Not inside a form

Don't put `bit-search` inside another `<form>`. It renders its own `<form>`, and forms can't be
nested.

### Keyboard shortcuts

Set `useKeyShortcuts` to let ⌘F or Ctrl+F focus the field and to show the shortcut hints. The hints
show only while the field is empty; once there's text, the clear button takes over.

Opt in only where the browser's Find can't reach the data, such as a virtualized list, because the
shortcut replaces it. On desktop, the app's own ⌘/Ctrl+F menu shortcut handles any press the search
declines.

Esc clears the field whether or not it's set, and only when there's text to clear. Inside a menu or
dialog, the first press clears the field and the second closes the overlay.

If several searches opt in, the one nearest focus wins. While a dialog is open, only a search inside
it responds.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001048-4366)

## Content

The placeholder defaults to "Search". A custom placeholder should be a clear, short instruction.
[confirm: draft rules for a custom placeholder:]

- Say what is searched: "Search vault", "Search members".
- Use sentence case and no ending punctuation.
- Keep longer help out of the placeholder; it disappears as soon as the user types.

## Accessibility

The component provides a "Search" label for screen readers, the `search` landmark, and
`aria-keyshortcuts` while `useKeyShortcuts` is on and the field is enabled. The hint badge is hidden
from screen readers. What you're responsible for:

- **Announce results.** [confirm: when results update as the user types, announce the result count,
  for example with the Angular CDK `LiveAnnouncer`.]

## Why

### Shortcuts override the browser's Find

With `useKeyShortcuts`, ⌘F or Ctrl+F focuses the search instead of opening the browser's Find. The
browser can only find what's rendered, so on a virtualized list it misses rows the search can reach.
It assumes the data is in the list, not in surrounding text; raise it for pages where users need the
browser's Find, such as long text.
