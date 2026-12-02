## Accessibility

What you're responsible for:

- **Label.** Give every checkbox a `bit-label` inside `bit-form-control` or `bit-form-control-card`,
  as in the examples. That label becomes the checkbox's accessible name; the checkbox has no name of
  its own.
- **Decorative leading elements.** Mark a custom `start` slot element `aria-hidden="true"` when it's
  decorative, as in the Custom leading element example.
