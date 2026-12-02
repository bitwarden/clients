## Why

### The form hosts the dialog

Putting `bit-dialog` on the `<form>` keeps the dialog's styling intact. [confirm: likely because a
wrapping `<form>` sits between the overlay and the dialog's flex layout, so the header, scrolling
body and footer stop sizing correctly. Raise it if a layout needs a form around only part of the
dialog.]
