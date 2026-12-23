## Usage

Add `bitTypography` to a text element to apply a text style: `h1` to `h6` for headings, `body1` and
`body2` for body text, and `helper` for small supporting text. Headings get a bottom margin; remove
it with `noMargin`.

```html
<h1 bitTypography="h1">Vault</h1>
```

### Semantic level and style

Pick the element for the document outline and the style for the look. They don't have to match:

```html
<h2 bitTypography="h5">Semantically an h2, styled as h5</h2>
```

## Accessibility

- **Heading levels.** Choose `<h1>`–`<h6>` by the page structure, not by the size you want. Don't
  skip levels to get a smaller heading; set the style with `bitTypography` instead.
