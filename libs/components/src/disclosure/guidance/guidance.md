## Usage

Use `bit-disclosure` with the `bitDisclosureTriggerFor` directive to show and hide an area of
content with a button. [confirm: when not to use it. Draft: for a list of actions, use `bitMenu`;
for content that floats over the page, use a popover.]

### Setup

Give the `bit-disclosure` a template reference and pass it to `bitDisclosureTriggerFor` on the
trigger. Bind `open` to set the starting state; it's hidden by default.

```html
<button
  type="button"
  bitIconButton="bwi-sliders"
  [bitDisclosureTriggerFor]="disclosureRef"
  [label]="'settings' | i18n"
></button>
<bit-disclosure #disclosureRef [(open)]="isOpen">Content to show and hide</bit-disclosure>
```

### Supported triggers

`bitDisclosureTriggerFor` works on any `<button>` and doesn't depend on its variant. It toggles
`open` on click and sets `aria-expanded` and `aria-controls`. In the apps it's used on:

- Icon button (`bitIconButton`, `primaryGhost`)
- Button (`bitButton`, `primaryGhost`)
- Link button (`<button bitLink>`)

## Accessibility

The component follows the
[Disclosure (Show/Hide)](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) pattern and sets
`aria-controls` and `aria-expanded` on the trigger. What you're responsible for:

- **Use a `<button>` as the trigger.**
- **Name the trigger.** Give it an accessible name, following the guidance for the trigger component
  you use (for an icon button, its `label`).
