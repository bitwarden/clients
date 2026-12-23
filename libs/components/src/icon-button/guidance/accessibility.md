## Accessibility

The `label` becomes the button's `aria-label` and its hover tooltip. What you're responsible for:

- **Always set `label`.** It's the only text alternative for the icon.
- **Include the berry in `label`.** The label replaces the button's content for screen readers, so
  a berry's meaning is only announced if the label says it.
- Everything in the [Button accessibility guidance](?path=/docs/component-library-button--docs)
  applies too.
