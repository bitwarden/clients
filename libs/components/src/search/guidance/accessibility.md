## Accessibility

The component provides a "Search" label for screen readers, the `search` landmark, and
`aria-keyshortcuts` when `useKeyShortcuts` is on. What you're responsible for:

- **Announce results.** [confirm: when results update as the user types, announce the result count,
  for example with the Angular CDK `LiveAnnouncer`.]
