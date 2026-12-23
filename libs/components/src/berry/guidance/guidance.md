## Usage

A berry is a small indicator of status or new notifications on another element, such as a
navigation item, button or icon button. For a text label, use a
[badge](?path=/docs/component-library-badge--docs). [confirm]

### Types

- **Status**: a dot for a status change or a new notification that isn't tied to a count.
- **Count**: a number for several new notifications. A count berry with no value, or a value of 0,
  isn't shown.

Use the default variant (`primary`) unless the scenario or design guidance calls for another, such
as `danger` for something that needs attention.

### Premium

Use the `premium` variant to point users toward a premium upgrade. Remove it the first time the user
clicks the element it sits on. Add `pulse` to have it pulse three times when it renders; it doesn't
pulse under reduced motion.

### On other components

Button, icon button, action chip and menu item position a `<bit-berry>` placed inside them, and hide
it while they're disabled. See each component's docs for placement.

### Large counts

Counts up to 99 show in a circle; 100 and up show in a pill. To cap the digits shown, set
`maxDigits`: values at or above `10^maxDigits` show the cap followed by `+`.

| `maxDigits` | Cap threshold | Shows  |
| ----------- | ------------- | ------ |
| `1`         | ≥ 10          | `9+`   |
| `2`         | ≥ 100         | `99+`  |
| `3`         | ≥ 1000        | `999+` |

Without `maxDigits` the full number shows. Set it only if the berry's context needs a cap. Cap by a
number of digits, not an arbitrary maximum.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=38367-199751)

## Accessibility

The berry has no role or accessible name of its own. What you're responsible for:

- **Supplemental only.** Use a berry alongside descriptive text. Don't rely on its color, or the
  berry alone, to convey important information.
- **Name it.** Describe what the berry means, either in the parent element's label or on the berry
  itself with `role="img"` and an `aria-label` (see the avatar's status example).
- **Contrast.** Make sure the berry has enough contrast with the elements around it.
