## Accessibility

The component sets `role="dialog"`, labels the dialog with its title, traps focus, closes on Escape
or a backdrop click (unless `disableClose` is set), and returns focus to the trigger on close. If
nothing in the dialog is autofocused, focus falls back to the title. What you're responsible for:

- **The trigger.** Tell assistive technology the trigger opens a dialog, for example with
  `aria-haspopup="dialog"`. [confirm: the docs suggested `aria-haspopup="true"`; `"dialog"` is the
  more specific value.]
- **A title.** Always set one, so screen readers announce it when the dialog opens.
- **Initial focus.** Focus should follow the visual order of the dialog's content. Usually that's
  the close button, but moving focus to the first interactive element is fine when the user is
  unlikely to close right away. Use `bitAutofocus` to set it. See
  [WCAG Focus Order](https://www.w3.org/WAI/WCAG21/Understanding/focus-order.html).
- **Dialogs opened from dialogs.** When a Simple Dialog opens from a Dialog, make sure focus moves
  into the Simple Dialog. If moving between dialogs would lose focus, call the dialog's
  `focusHeader()`.
