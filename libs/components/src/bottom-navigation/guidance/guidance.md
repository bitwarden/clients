## Usage

`bit-bottom-navigation` is the primary navigation in the browser extension. It gives persistent
access to the top-level pages so users can switch between core features. Space is limited, so use it
only for the highest-priority areas, not for secondary or nested workflows.

Pass the items in `navButtons`. Each `label` is an i18n key, not display text.

### Number of items

Use three to five items. For fewer than three, use a different pattern. For more than five, cut the
number of top-level destinations.

### Active item

Only one item is active at a time. The component marks the item matching the current route with
color, weight and `aria-current="page"`.

Design specifies that tapping the active item scrolls that page back to the top instead of
navigating again; the component doesn't do this yet.

### Berries

Set `showBerry` to show a dot berry on an item with new or important unread content, such as a
pending action or alert. Don't show berries on more than two items at once.

Design specifies a count berry for when the number matters to the user; the component only shows a
dot.

### Layout

Items share the bar's width evenly, and long labels truncate with the full label in a tooltip. Both
are handled by the component.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002177-12059)

## Content

- Use one word for each label where you can, and never more than two.
- Write labels in sentence case.
- Name the destination, not the action the user is taking.
