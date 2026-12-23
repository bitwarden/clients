## Usage

Use `bit-chip-group` for a row of related memberships or tags when:

- the count varies per row
- the available width is unpredictable, such as a table cell or a resizable panel
- each chip should be individually actionable

[confirm: for a few chips in a space that fits them, lay out `bit-chip` or `bit-chip-action`
directly instead.] To compare chip types, see the
[Chip overview](?path=/docs/component-library-chips--docs).

### Items

Pass chips as data through `chips`. Every `ChipGroupItem` needs an `id` and a `label`.

```html
<bit-chip-group
  [chips]="sharedFolders"
  accessibleName="Shared folders"
  (chipSelect)="filterBy($event.id)"
></bit-chip-group>
```

```ts
readonly sharedFolders: ChipGroupItem[] = [
  { id: "1a2b", label: "Engineering", variant: "subtle", startIcon: "bwi-shared-folder" },
  { id: "3c4d", label: "Design", variant: "subtle", startIcon: "bwi-shared-folder" },
];
```

### Selection

Activating a chip, in the row or in the overflow popover, emits the whole item through
`chipSelect`, so you don't need a second lookup to get its label. The group holds no selection
state. Handle the result yourself (filter a table, navigate, open a dialog), and pass a new `chips`
array if the visible chips should change. Selecting from the popover closes it first, so focus isn't
stranded in a list you're about to change.

### Dismissible

Set `dismissible` for a row of removable selections, such as active filters. Chips render with a
dismiss button as their only control: the chip body isn't clickable and `chipSelect` never fires.
Dismissing a chip, in the row or the popover, emits it through `chipDismiss`; remove it yourself.
The popover stays open until it's empty. `variant` is ignored, and the `+N` chip stays an action
chip.

### Overflow

Chips sit in a single row that never wraps. Chips that don't fit are collected behind a trailing
`+N` chip that opens a popover listing them. How many show depends only on the container's width.

The first chip is always visible; at very small widths it truncates instead.

With no chips, the group renders an empty container and no `+N` chip. If you need an empty state,
such as an em dash or "None", render it yourself in place of the group.

### Group size

Set `size` on the group, not per chip. It applies to the `+N` chip too.

### Icons

Each chip can have its own `startIcon`. Use the same icon across chips that mean the same kind of
thing, such as a set of shared folders, so the icon reads as a category marker.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=37549-50983)

## Accessibility

The component renders each chip as a button named by its label inside a `role="group"`, labels the
`+N` chip "Show N more", gives every chip a tooltip with its full label, and moves focus to the
`+N` chip (or the last visible chip) when resizing hides the focused one. What you're responsible
for:

- **Naming the group.** Pass `accessibleName` (for example "Shared folders") when nothing nearby
  says what the collection is. Chip labels say what each chip is, not what the set is. Omit it when
  a column header or heading already does that job.
- **Naming dismissible chips.** In a dismissible group, each dismiss button is named "Remove" plus
  the item's label. Give an item an `accessibleName` when its visible label leans on context, such
  as an icon, to identify it. It also fills the tooltip.

## Why

### Chips are passed as data

The group renders each item twice, once in the row and once in the overflow popover. Describing
items as data lets it build both from one source. Raise it if you need chip content that an item
can't describe.

### No item limit

There's no `maxItems` input. Sizing is measured, so the number of visible chips follows the
container's width. [confirm: reason not written down. Likely: a fixed count either wastes space or
overflows in a table cell. Raise it when a design needs a fixed count regardless of width.]

### One size per group

A row of mismatched chip heights isn't a supported design, so `size` lives on the group.
[confirm: assumes every chip in a row has the same weight. Raise it if a design mixes sizes in one
row.]
