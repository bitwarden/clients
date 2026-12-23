## Usage

Use `bit-section` to group related content on a page. It renders a semantic `<section>` and adds a
responsive bottom margin. It adds no visual container; for that, put a `bit-card` or `bit-item`
inside it.

```html
<bit-section>
  <div>Lots of amazing content!</div>
</bit-section>
```

### Margin

Set `disableMargin` to remove the bottom margin, for example on the last section of a page.

### Section header

Put a `bit-section-header` inside the section for its heading. Use a `bitTypography` element for the
title, usually an `h2` styled as `h6`.

```html
<bit-section>
  <bit-section-header>
    <h2 bitTypography="h6">I'm a section header</h2>
    <button bitIconButton="bwi-star" label="Favorite" size="small" slot="end"></button>
  </bit-section-header>
  <bit-card>
    <h3 bitTypography="h3">I'm card content</h3>
  </bit-card>
</bit-section>
```

### Header padding

When the header's next sibling is, or contains, a `bit-card`, `bit-card-segmented` or `bit-item`, the
header adds bottom and side padding to line up with the card's rounded corners. Anywhere else, it
adds no padding.

### Header slots

| Slot         | Description                     |
| ------------ | ------------------------------- |
| default      | title text of the header        |
| `slot="end"` | placed at the end of the header |

The default slot can also hold a title suffix, usually an icon or icon button; the header spaces
its children for you. The end slot usually holds text or an icon button.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002242-53463).
The design there is an update that isn't built yet.

## Accessibility

What you're responsible for:

- **Heading level.** Pick the title's heading element to fit the page's heading order, and style it
  with `bitTypography` separately. `h2` styled as `h6` is the usual pairing.
