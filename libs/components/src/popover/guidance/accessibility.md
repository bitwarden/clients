## Accessibility

The popover handles Esc, the close button and focus. `bitPopoverTriggerFor` sets `aria-expanded`.
What you're responsible for:

- **An accessible name on the trigger.** An icon-only trigger, such as the question icon, needs a
  label, for example with `appA11yTitle`.
- **A title.** Set `title` so screen readers can announce what the popover is about.
- [confirm: should a coachmark opened from code move focus into the popover, and does
  `PopoverService.open` do that already?]
