## Usage

Chips are compact elements for values, options or actions that are secondary to the main content.
Use them when items need to be recognizable at a glance, quick to act on, and easy to group or
compare. They suit dense interfaces where space and speed matter.

### Which chip to use

- **`bit-chip`**: a value the user added or selected and can remove, such as a tag or a selected
  item. See [Chip](?path=/docs/component-library-chips-chip--docs).
- **`bit-chip-action`**: one contextual action that doesn't change selection state, as a button or
  a link. It complements primary buttons rather than competing with them. See
  [Chip Action](?path=/docs/component-library-chips-chip-action--docs).
- **`bit-chip-group`**: a single row of action chips or removable chips whose count varies, in a
  space of unpredictable width such as a table cell or resizable panel. See
  [Chip Group](?path=/docs/component-library-chips-chip-group--docs).
- **`bit-chip-filter`**: deprecated. To filter a list or table, use
  [`bit-filter-menu`](?path=/docs/component-library-filter-menu--docs). See
  [Chip Filter](?path=/docs/component-library-chips-chip-filter-deprecated--docs) for existing uses.

### When not to use a chip

[confirm: not documented yet. Draft:]

- For the main action on a page, use `bitButton`.
- For a status or count the user can't act on, use `bitBadge`.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=37549-50983)

## Content

- Keep chip labels to one or two words so a row of chips stays scannable.
- Use a label that clearly identifies what the chip represents.
- Long labels truncate with an ellipsis instead of wrapping (see the Long label example).

## Accessibility

When you place chips on a background other than the default, check contrast in both light and dark
themes. Each chip's page covers its own naming rules.
