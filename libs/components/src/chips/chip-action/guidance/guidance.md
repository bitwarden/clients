## Usage

Use `bit-chip-action` for a quick, one-off action tied to the current view, such as sorting or
going to related content. It has no selection state and takes no input. For a removable value, use
`bit-chip`. For the page's main action, use `bitButton`. To compare chip types, see the
[Chip overview](?path=/docs/component-library-chips--docs).

### `<button>` or `<a>`

- Acting on the current page: `<button bit-chip-action>`
- Navigating to another page: `<a bit-chip-action>`

```html
<button bit-chip-action label="Add" startIcon="bwi-plus" (click)="add()"></button>
<a bit-chip-action label="View all" [routerLink]="['/items']"></a>
```

### Variants

- **`primary`**: high-emphasis actions. The default.
- **`subtle`**: lower-emphasis actions.
- **`accent-primary`** and **`accent-secondary`**: accent brand colors, for when the scenario or
  design guidance calls for them. Otherwise use the default.

Don't use `filter`. It's deprecated and only exists for `bit-chip-filter`.

### Size

Large is the default. Use `small` only when the layout or design guidance calls for it.

### Berry

Place a `<bit-berry>` inside the chip to center it on the top-end corner. It's hidden while the chip
is disabled. A status berry has no text, so add its meaning to the chip's accessible name if it
matters.

```html
<button bit-chip-action startIcon="bwi-premium" label="30 days">
  <bit-berry type="status" variant="premium"></bit-berry>
</button>
```

### Truncation

Labels truncate at `tw-max-w-52`. To change that limit, pass another `tw-max-w-*` class to
`maxWidthClass`.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=37549-50983)
