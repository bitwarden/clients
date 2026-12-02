## Accessibility

Option labels, tooltips, option tiles and the dismiss buttons on collapsed chips are handled by the
component. What you're responsible for:

- **A reason on disabled chips.** `disabledTooltip` becomes the trigger's accessible description,
  so keyboard and screen reader users hear why the chip is unavailable, not just that it is.
- **A readable chip label.** It's the chip's accessible name.
