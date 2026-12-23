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
