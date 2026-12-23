## Usage

Use an icon tile for a `bwi` icon set in a colored square, to add visual interest and break up dense
sections. It's decorative and not interactive, so it shouldn't imply an action. [confirm: when not
to use. Likely: use `bit-icon` for a plain inline icon, and `bit-avatar` for a person.]

### Matching colors

Don't mismatch color coding. Inside a color-coded component, such as a status callout, use the tile
variant that matches its color.

### Variants

There are two groups:

- **Decorative color families** (`brand`, `teal`, `green`, `orange`, `red`, `purple`, `gray`): the
  categorical palette. Each takes `emphasis`: `subtle` (default) for lower-emphasis indicators,
  `bold` for higher-emphasis ones.
- **Semantic variants**: older aliases that ignore `emphasis` and always render subtle. Use whichever
  name best communicates intent at the call site.

| Semantic variant | Renders as         | Use for                                                      |
| ---------------- | ------------------ | ------------------------------------------------------------ |
| `primary`        | `brand` (subtle)   | Brand-colored indicators and primary visual elements.        |
| `success`        | `green` (subtle)   | Successful operations, positive status, or completed states. |
| `danger`         | `red` (subtle)     | Errors, destructive actions, or critical warnings.           |
| `warning`        | `orange` (subtle)  | Caution states, alerts, or situations requiring attention.   |
| `dark`           | — (unique styling) | High-contrast indicators on light backgrounds.               |

### Custom color

Pass a hex value to `color` to match an arbitrary color, typically a user's avatar color. It
overrides `variant` and `emphasis`. The icon color and the ±15% border are handled by the
component.

```html
<bit-icon-tile icon="bwi-star" color="#f8e71c" />
```

### Vault tiles

Vaults are shown with icon tiles, color-coded by vault type:

| Vault                              | Tile color                               |
| ---------------------------------- | ---------------------------------------- |
| My vault                           | The user's avatar color, through `color` |
| Team, Enterprise and Free 2-person | `purple`                                 |
| Families                           | `teal`                                   |
| All items                          | `brand`                                  |

### Sizes

- **`xs`** (16px): dense layouts or inline with text.
- **`sm`** (24px): list items or compact cards.
- **`base`** (32px): most cases.
- **`lg`** (48px): prominent features or cards.
- **`xl`** (64px): hero sections or feature highlights.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001759-1702)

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
