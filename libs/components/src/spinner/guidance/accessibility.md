## Accessibility

The component hides the animation from screen readers and renders `title` as visually hidden text,
"Loading" by default. What you're responsible for:

- **Specific title.** When "Loading" isn't enough, set a `title` that says what's happening.

```html
<bit-spinner variant="primary" size="base" title="Processing payment"></bit-spinner>
```

- **Announce changes.** The spinner isn't a live region, so it isn't announced when it appears.
  [confirm: announce loading and completion with a `role="status"` region or `LiveAnnouncer` when
  the spinner appears after a user action.]
