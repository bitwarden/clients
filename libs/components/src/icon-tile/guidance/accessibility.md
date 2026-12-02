## Accessibility

Tiles are decorative by default; with an `ariaLabel` they get `role="img"`. What you're responsible
for:

- **No `ariaLabel`** in most cases, since tiles are decorative.
- **An `ariaLabel` only when the tile carries meaning** that no nearby text gives, such as a
  status.

```html
<!-- Carries meaning -->
<bit-icon-tile icon="bwi-check-circle" variant="success" ariaLabel="Payment successful" />

<!-- Decorative -->
<bit-icon-tile icon="bwi-star" variant="primary" />
```
