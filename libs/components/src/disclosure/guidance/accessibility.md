## Accessibility

The component follows the
[Disclosure (Show/Hide)](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) pattern and sets
`aria-controls` and `aria-expanded` on the trigger. What you're responsible for:

- **Use a `<button>` as the trigger.**
- **Name the trigger.** Give it an accessible name, following the guidance for the trigger component
  you use (for an icon button, its `label`).
