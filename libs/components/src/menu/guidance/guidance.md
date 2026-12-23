## Usage

Use a menu for a set of actions, selections or navigation options that opens from a trigger, such
as a button, and doesn't need to be visible all the time. For choosing a form value, use
`bit-select` or `bit-multi-select`; their options list is the input menu. For filtering a list, use
the [Filter Menu](?path=/docs/component-library-filter-menu--docs); it's built on `bit-menu` and
covers the filter menu case.

Avoid a menu with only two options. Consider a
[toggle group](?path=/docs/component-library-toggle-group--docs) instead.

### Composition

A menu is a `bit-menu` with `bitMenuItem` children. Items can be anchors or buttons. Use
`bit-menu-divider` to separate groups of items. Open the menu with `bitMenuTriggerFor` on the
trigger.

```html
<button type="button" bitButton buttonType="secondary" [bitMenuTriggerFor]="myMenu">
  Open menu
</button>

<bit-menu #myMenu>
  <a href="#" bitMenuItem>Anchor link</a>
  <button type="button" bitMenuItem>Button</button>
  <bit-menu-divider></bit-menu-divider>
</bit-menu>
```

### Menu items

| Slot           | Description                                         |
| -------------- | --------------------------------------------------- |
| default        | primary text or arbitrary content                   |
| `slot="start"` | commonly an icon or avatar; before the default slot |
| `slot="end"`   | commonly an icon; after the default slot            |

```html
<button type="button" bitMenuItem>
  <bit-icon name="bwi-key" slot="start" />
  Menu item with icons
  <bit-icon name="bwi-angle-right" slot="end" />
</button>
```

- Use an anchor for navigation and a button for an action.
- Use `variant="danger"` for destructive actions.
- Give every item a leading icon, or none of them.
- Use trailing text, such as counts and status indicators, sparingly for supporting metadata.

### Berries

Place a `<bit-berry>` inside the menu item to show it right after the label, before any `slot="end"`
content. It's hidden while the item is disabled.

```html
<button type="button" bitMenuItem>
  Edit
  <bit-berry type="status" variant="premium"></bit-berry>
</button>
```

### Icon tiles

Put a `bit-icon-tile` in `slot="start"` when the leading visual should use color to tell categories
of items apart.

```html
<button type="button" bitMenuItem>
  <bit-icon-tile icon="bwi-globe" variant="brand" size="xs" slot="start" />
  Menu item with an icon tile
</button>
```

- Always use `size="xs"`, so menu items and select options share the same leading-visual footprint.
- Use a tile for every item in the menu, or for none of them.
- Leave `ariaLabel` unset. The tile is decorative; the item text carries the meaning.

### Action menus

Action menus hold contextual actions such as edit, delete and copy, for example on a row or card.
The menu has no set width or height; it sizes to its content. Design specifies a 200px default width,
400px maximum width and 400px maximum height, with longer labels truncated and shown in full in a
tooltip on hover; the component doesn't do this yet.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002012-11837)

## Content

- Keep labels short and scannable: aim for 1–3 words, in sentence case.
- Give danger items a clear, specific verb for the destructive operation, such as "Delete" or
  "Remove".
- Don't repeat the label in trailing text, such as a count or status.
- [confirm: draft] Start other items with a verb that says what happens, such as "Edit" or "Copy
  password", and don't repeat the trigger's label in every item.

## Accessibility

The component sets the trigger's `aria-haspopup` and `aria-expanded`, the menu and item roles, arrow
key navigation, and closing with Escape or a click outside. What you're responsible for:

- **Name the menu when needed.** Set `ariaLabel` on `bit-menu` when it needs a name to tell it apart
  from other menus.
- **Element type.** Use anchors for navigation and buttons for actions.
- **Berries.** A status berry has no text. If it matters, add its meaning to the item's accessible
  name.

## Why

### Leading visuals on every item or none

[confirm: reason not written down. Likely: mixed items don't line up and the list is harder to scan.
Raise it when only one item has an obvious icon.]

### Danger variant for destructive actions

[confirm: reason not written down. Likely: red marks the action that can't be undone before the
user picks it. Raise it for actions that remove something but can be undone.]
