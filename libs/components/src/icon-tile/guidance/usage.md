## Usage

Use an icon tile for a `bwi` icon set in a colored square, as a status, category or type indicator
next to content. [confirm: when not to use. Likely: use `bit-icon` for a plain inline icon, and
`bit-avatar` for a person or organization.]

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
overrides `variant` and `emphasis`; the icon color is picked automatically for contrast.

```html
<bit-icon-tile icon="bwi-star" color="#f8e71c" />
```

### Sizes

- **`xs`** (16px): dense layouts or inline with text.
- **`sm`** (24px): list items or compact cards.
- **`base`** (32px): most cases.
- **`lg`** (48px): prominent features or cards.
- **`xl`** (64px): hero sections or feature highlights.
