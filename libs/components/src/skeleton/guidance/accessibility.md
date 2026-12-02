## Accessibility

The skeleton components are hidden from screen readers, so a page full of them doesn't announce the
same thing many times. What you're responsible for:

- **Announce loading once for the page.** Announce that content is loading when the skeletons
  appear, and that it has loaded when they're gone. Use the
  [Angular CDK LiveAnnouncer](https://material.angular.dev/cdk/a11y/overview#liveannouncer) with
  `polite` politeness, or your own `role="status"` or `aria-live` region. Localize both messages.
