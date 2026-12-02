## Accessibility

The callout renders an `aside` landmark, named by its title when it has one. What you're
responsible for:

- **Unique name.** Each landmark on a page needs a unique accessible name
  ([Deque axe rule](https://dequeuniversity.com/rules/axe/4.10/landmark-unique?application=axeAPI)).
  If the callout has no visible title, set `accessibleName`. Without either, it falls back to
  "callout {number}, {type}".
- **Contrast inside the callout.** The callout background is colored, so check links and buttons
  you add to the content. Only `info` [confirm: the old docs' `default` type was renamed `subtle`;
  do `subtle` and `accent-primary` also meet this after the color refresh?] meet WCAG contrast with
  `primary` link and button styling. Use the `secondary` `bitLink` style in the other types.
