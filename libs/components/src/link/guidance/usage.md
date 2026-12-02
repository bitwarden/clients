## Usage

Use `<a bitLink>` to send users to another page, an anchor on the current page, or an external
resource. Don't use link styling for actions that change the UI, such as opening a dialog,
submitting a form or toggling a state; use a [button](?path=/docs/component-library-button--docs)
instead.

Links can sit inline in body copy or stand alone. Inline link text should fit naturally into the
sentence. Place a standalone link close to the content it relates to.

### Inactive links

Only the `<button bitLink>` form can be inactive; `disabled` does nothing on `<a bitLink>`.
[confirm: what to do instead, such as hiding the link]

### Link types

- **`default`**: the standard choice for most contexts, in the brand color.
- **`subtle`**: matches the main text color. For lower-emphasis areas, such as secondary navigation
  or helper text, where the brand color would compete with the main content.
- **`contrast`**: on dark or strongly colored backgrounds, or a light background in dark theme.
- **`light`**: always light, even in dark theme.
- **`warning`**, **`success`**, **`danger`**, **`accent-primary`**: only for a link tied to a
  status message of the same type, such as inside a callout or banner. Don't use status colors for
  decoration or to draw attention.

`primary` and `secondary` are deprecated; use `default` and `subtle`. Design specifies `default` as
the standard link, but the input still defaults to `primary`, so set `linkType="default"`
explicitly.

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

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=34623-20052)
