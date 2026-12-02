## Accessibility

Tiles are decorative by default; with an `ariaLabel` they get `role="img"`. What you're responsible
for:

- **An `ariaLabel` when the tile carries meaning** that no nearby text gives: a status (success,
  error, warning) or a category or type.
- **No `ariaLabel`** on decorative tiles, or when adjacent text already says the same thing.

```html
<!-- Carries meaning -->
<bit-icon-tile icon="bwi-check-circle" variant="success" ariaLabel="Payment successful" />

<!-- Decorative -->
<bit-icon-tile icon="bwi-star" variant="primary" />
```
