## Accessibility

The tooltip opens on keyboard focus as well as hover. What you're responsible for:

- **Describing the host.** The tooltip isn't linked to its host by default. Set
  `addTooltipToDescribedby` to add it to the host's `aria-describedby` only when the tooltip is
  extra, non-essential context. Skip it when the host's label already says the same thing, or screen
  readers will repeat it.
