## Accessibility

The popover handles Esc, the close button and focus: when it opens, focus moves to its title.
`bitPopoverTriggerFor` sets `aria-expanded`.
What you're responsible for:

- **An accessible name on the trigger.** An icon-only trigger, such as the question icon, needs a
  label, for example with `appA11yTitle`.
- **A title.** Set `title`. Focus lands on it when the popover opens, so it's what screen readers
  announce first.
- **Coachmarks opened from code.** `PopoverService.open` moves focus into the popover and traps it
  there, like a trigger does. [confirm: is that right for a coachmark that opens without user
  action?]
