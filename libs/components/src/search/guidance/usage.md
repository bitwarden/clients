## Usage

Use `bit-search` to filter or search the content of a page, list or table. Bind it with `ngModel` or
a form control. For a field that is part of a form, use a regular input in `bit-form-field`.

### Not inside a form

Don't put `bit-search` inside another `<form>`. It renders its own `<form>`, and forms can't be
nested.

### Keyboard shortcuts

Set `useKeyShortcuts` to let ⌘F or Ctrl+F focus the field and to show the shortcut hints. Escape
clears the field whether or not it's set. The shortcut doesn't fire while a dialog is open, unless
the search is inside that dialog.

Turn it on for one search per view. With two, both handle the shortcut and the last one to handle
it takes focus.
