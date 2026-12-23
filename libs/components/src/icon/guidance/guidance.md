## Usage

Use `bit-icon` for Bitwarden Web Icons (`bwi-*` font icons). For SVG illustrations, use
[`bit-svg`](?path=/docs/component-library-svg--docs) instead. Inside a button, use the button's
`startIcon`/`endIcon` or `bitIconButton` rather than a nested `bit-icon`.

```html
<bit-icon name="bwi-lock" />
```

### Icon names

Valid names are listed in the `BitwardenIcon` type (e.g. `bwi-lock`, `bwi-user`, `bwi-key`).

### Styling

The icon is an inline element. Size and color it with Tailwind classes:

```html
<bit-icon name="bwi-lock" class="tw-text-primary-500 tw-text-2xl" />
```

Set `fixedWidth` when icons stack in a column, such as in a list or menu, so their labels line up.
It gives every icon the same width with the glyph centered. Nav items and select options do this.

## Accessibility

Icons are decorative (`aria-hidden`) by default. What you're responsible for:

- **An `ariaLabel` when the icon carries meaning** that no nearby text gives, such as a status icon.
  Leave it off when text next to the icon says the same thing.

```html
<bit-icon name="bwi-lock" [ariaLabel]="'Secure lock'" />
```
