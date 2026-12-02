## Usage

An avatar represents a user profile. Its color helps users spot the active account and tell
accounts apart, such as a personal and a work account in the account switcher.

### Static

By default the avatar isn't interactive and has no hover or focus states. Use it inside a larger
element, such as a list item, table row or card, to tell accounts apart.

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

Project a status [berry](?path=/docs/component-library-berry--docs) into the `status` slot, choosing
the variant that fits the status. The avatar sizes it and places it in the top end corner.

```html
<bit-avatar text="Walt Walterson" size="2xl">
  <bit-berry
    slot="status"
    type="status"
    variant="success"
    role="img"
    [attr.aria-label]="'online' | i18n"
  ></bit-berry>
</bit-avatar>
```
