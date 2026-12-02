## Accessibility

`bit-form-field` links hints and errors to the control with `aria-describedby`, marks invalid
controls with `aria-invalid`, adds the required marker, prefixes errors with an icon, and shows
errors only once a field is touched. What you're responsible for:

- **Icon buttons in fields.** Give prefix and suffix icon buttons a `label` (or `appA11yTitle`).
- **Error summary on submit.** It must be announced after submit, even if it was already on screen;
  `bit-error-summary` is an assertive live region.
- **Contrast in custom fields.** Field inputs need 3:1 contrast with the form's background.
