## Accessibility

By default the banner has `role="status"` and `aria-live="polite"`, so screen readers announce it
when it appears. What you're responsible for:

- **Announcements.** Set `[useAlertRole]="false"` when the banner shouldn't be announced.
  [confirm: when is that? Today only the browser fill-assist banner turns it off.]
- **Links and buttons.** Match `linkType` and `buttonType` to the banner `variant` so they keep
  enough contrast on the banner background.
