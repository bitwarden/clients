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

## Content

- Keep link text concise: aim for 1–2 words, and no more than 4.
- Use sentence case and no ending punctuation.
- Be specific. Say where the link goes, such as "Billing history". Avoid vague phrases like "Click
  here" or "Read more".
- When a link opens in a new tab or window, add a trailing external-link icon
  (`endIcon="bwi-external-link"`) so the navigation doesn't surprise users.
- Inside a sentence, link the few words that describe the destination, not the whole sentence.

## Accessibility

The component keeps an inactive `<button bitLink>` focusable with `aria-disabled`. What you're
responsible for:

- **Contrast.** Use each link type only on backgrounds where it meets WCAG contrast, in both light
  and dark themes.
- **Element type.** Use `<a bitLink>` for navigation, so screen readers announce a link. For
  actions, use a button component, which screen readers announce as a button.
