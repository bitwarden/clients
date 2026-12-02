## Accessibility

The component sets the `progressbar` role and its value attributes. What you're responsible for:

- **Unique accessible name.** Every progress bar needs one. The `label` slot provides it; without a
  label, set `accessibleName`. With neither, the bar falls back to "progress bar \{number\}", which
  says nothing about what it measures.
- **Password strength.** Set `aria-describedby` on the password field to the progress bar's
  `progressBarId`. Screen readers then read the strength after the user finishes typing.
