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

- Icon button (`bitIconButton`)

[confirm: the docs listed only the icon button `muted` variant, which no longer exists. The
examples use the default `primaryGhost`. Which variants are supported?]
