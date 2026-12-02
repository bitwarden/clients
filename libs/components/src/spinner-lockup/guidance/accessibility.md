## Accessibility

The component includes a spinner that screen readers read as "Loading", followed by the title and
description. What you're responsible for:

- **Avoid repeating "Loading".** [confirm: a title of "Loading" is read as "Loading Loading". Should
  the title avoid it, or should the lockup hide the spinner's text?]
- **Announce changes.** The lockup isn't a live region. [confirm: announce loading and completion
  with a `role="status"` region or `LiveAnnouncer` when it appears after a user action.]
