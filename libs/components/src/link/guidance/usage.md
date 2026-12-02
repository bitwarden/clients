## Usage

Use `bitLink` for navigation inside text, and for low-emphasis actions that should read as text. For
an action that needs to stand out, use `bitButton`. [confirm]

### `<a>` or `<button>`

- Navigating to another page: `<a bitLink>`
- Acting on the current page: `<button bitLink>`

Only the `<button>` form can be inactive; `disabled` does nothing on `<a bitLink>`. [confirm: what
to do instead, such as hiding the link]

### Link types

- **`default`**: the most common, in the brand color.
- **`subtle`**: matches the main text color.
- **`contrast`**: on a dark background, or a light background in dark theme.
- **`light`**: always light, even in dark theme.
- **`warning`**, **`success`**, **`danger`**, **`accent-primary`**: inside a callout or banner of the
  same type.

`primary` and `secondary` are deprecated; use `default` and `subtle`. `primary` is still the input's
default, so set `linkType="default"` explicitly. [confirm: should the default change to `default`?]

### Small text

For a smaller link, add `tw-text-sm`. It matches the `body2` typography variant.

### Icons

Use `startIcon` or `endIcon` with a `bwi-*` name. Don't put a `<bit-icon>` inside the link; its
spacing and color won't match.

```html
<a bitLink startIcon="bwi-plus-circle">Add item</a> <a bitLink endIcon="bwi-angle-right">Next</a>
```

### Truncation

Set `truncate` to cut long text with an ellipsis. The link's container must have a bounded width,
such as a `bit-cell` or a block or flex parent with a set width.
