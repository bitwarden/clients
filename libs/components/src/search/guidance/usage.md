## Usage

Use `bit-search` to help users find content on a page, list or table by entering keywords or
queries. Bind it with `ngModel` or a form control. Don't use a regular text input in place of a
search field. For a form field that collects data rather than searching, use an input in
`bit-form-field`.

### Not inside a form

Don't put `bit-search` inside another `<form>`. It renders its own `<form>`, and forms can't be
nested.

### Keyboard shortcuts

Set `useKeyShortcuts` to let ⌘F or Ctrl+F focus the field and to show the shortcut hints. Escape
clears the field whether or not it's set. The shortcut doesn't fire while a dialog is open, unless
the search is inside that dialog.

Turn it on for one search per view. With two, both handle the shortcut and the last one to handle
it takes focus.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001048-4366)
