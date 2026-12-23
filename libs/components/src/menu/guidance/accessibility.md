## Accessibility

The component sets the trigger's `aria-haspopup` and `aria-expanded`, the menu and item roles, arrow
key navigation, and closing with Escape or a click outside. What you're responsible for:

- **Name the menu when needed.** Set `ariaLabel` on `bit-menu` when it needs a name to tell it apart
  from other menus.
- **Element type.** Use anchors for navigation and buttons for actions.
- **Berries.** A status berry has no text. If it matters, add its meaning to the item's accessible
  name.
