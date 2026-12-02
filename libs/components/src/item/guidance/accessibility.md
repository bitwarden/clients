## Accessibility

`bit-item-group` is a list and each `bit-item` in it a list item. What you're responsible for:

- **Name the group** with `aria-label` or `aria-labelledby`.

  ```html
  <bit-item-group aria-label="My items">
    <bit-item>...</bit-item>
  </bit-item-group>
  ```

- **Use the right element for the content**: an anchor to navigate, a button to act, a static
  container when there's no main action.
- **Label icon-only actions** in the `end` slot.
