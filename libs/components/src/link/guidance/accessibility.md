## Accessibility

The component keeps an inactive `<button bitLink>` focusable with `aria-disabled`. What you're
responsible for:

- **Contrast.** Use each link type only on backgrounds where it meets WCAG contrast, in both light
  and dark themes.
- **Element type.** Use `<a>` for navigation and `<button>` for actions, so screen readers announce
  the right role.
