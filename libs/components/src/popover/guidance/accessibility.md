## Accessibility

The popover handles Esc, the close button and focus. `bitPopoverTriggerFor` sets `aria-expanded`.
What you're responsible for:

- **An accessible name on the trigger.** An icon-only trigger, such as the question icon, needs a
  label, for example with `appA11yTitle`.
- **A title.** Set `title` so screen readers can announce what the popover is about.
- **Coachmarks opened from code.** `PopoverService.open` moves focus into the popover and traps it
  there, like a trigger does. [confirm: is that right for a coachmark that opens without user
  action?]
