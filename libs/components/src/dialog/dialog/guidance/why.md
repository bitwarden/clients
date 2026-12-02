## Why

### The form hosts the dialog

Putting `bit-dialog` on the `<form>` keeps the dialog's styling intact. The dialog puts its width,
90vh max height and flex column layout on its host element, which the scrolling body and footer
size against. A wrapping `<form>` would be an extra, unstyled element between the overlay and that
host. Raise it if a layout needs a form around only part of the dialog.
