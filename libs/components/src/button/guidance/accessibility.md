## Accessibility

The component keeps disabled buttons focusable with `aria-disabled`. What you're responsible for:

- **Contrast off the default backgrounds.** Every type meets WCAG contrast on `background` and
  `background-alt`. On any other background, check contrast in both light and dark themes.
- **Loading.** Screen readers announce the loading state's `aria-label` ("loading" by default). When
  the action finishes, confirm it another way, such as a success toast.
- **Accessible names.** A button with visible text needs nothing else. Don't add `appA11yTitle`; it
  makes screen readers repeat the label. Use `appA11yTitle` only on an element with no text.
- **Berries.** A status berry has no text, so screen readers don't announce it. If it matters, add
  its meaning to the button's accessible name. A count berry's number is read as part of the name.
