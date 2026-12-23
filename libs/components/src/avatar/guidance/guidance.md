## Usage

An avatar represents a user profile. Its color helps users spot the active account and tell
accounts apart, such as a personal and a work account in the account switcher.

### Static

By default the avatar isn't interactive and has no hover or focus states. Use it inside a larger
element, such as a list item, table row or card, to tell accounts apart. Don't add a status berry to
a static avatar.

### Interactive

Use `button[bit-avatar]` when the avatar opens a secondary menu, such as an account switcher or
dropdown. It gets hover and focus states, and supports an inactive state.

### Color

The background color is chosen in this order:

1. **`color`**: a palette color (`teal`, `coral`, `brand`, `green`, `purple`) or any CSS color.
2. **`id`**: a unique string that always generates the same color.
3. **`text`**: the string whose first letters show in the avatar, usually the user's name.

Prefer palette colors over custom colors.

### Status

Show a status only on an interactive avatar. Project a status
[berry](?path=/docs/component-library-berry--docs) into the `status` slot, choosing the variant that
fits the status. The avatar sizes it and places it in the top end corner.

```html
<button type="button" bit-avatar text="Walt Walterson" size="2xl">
  <bit-berry
    slot="status"
    type="status"
    variant="success"
    role="img"
    [attr.aria-label]="'online' | i18n"
  ></bit-berry>
</button>
```

### Not built yet

Design also has an image avatar and an avatar label (name and helper text beside the avatar). These
are designed, not built yet.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=33595-27003)

## Accessibility

The component provides focus and hover states when used as a button. What you're responsible for:

- **Contrast.** The avatar's background needs 3:1 contrast with what's behind it. Palette colors
  are chosen for this; check custom colors in both light and dark themes.
- **Status name.** Give the status berry an accessible name, since color alone doesn't convey its
  meaning.

## Why

### Palette colors over custom colors

The palette colors match the rest of the Bitwarden palette and are chosen for contrast. A custom
color may not meet either. Raise it when a product need, such as a user-picked color, requires a
custom value.
