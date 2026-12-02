## Accessibility

The component keeps an inactive `<button bitLink>` focusable with `aria-disabled`. What you're
responsible for:

- **Contrast.** Use each link type only on backgrounds where it meets WCAG contrast, in both light
  and dark themes.
- **Element type.** Use `<a bitLink>` for navigation, so screen readers announce a link. For
  actions, use a button component, which screen readers announce as a button.
