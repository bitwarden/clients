## Usage

Use filter chips to narrow a list or table. [confirm: when not to use. Likely: use `bit-search` for
free-text matching, and a form `bit-select` when the choice is a form value rather than a filter.]

### Composition

A chip is single-select by default, with radio buttons; add `multiple` for a checkbox-style
multi-select.

```html
<bit-filter-menu key="type" placeholderText="Type" unsetLabel="All">
  <bit-filter-option [value]="'login'" [count]="12">Login</bit-filter-option>
  <bit-filter-option [value]="'card'" [count]="3">Card</bit-filter-option>
</bit-filter-menu>

<bit-filter-menu key="vault" placeholderText="Vault" multiple>
  <bit-filter-option [value]="'mine'" [count]="20">My vault</bit-filter-option>
  <bit-filter-option [value]="'acme'" [count]="11">Acme corporation</bit-filter-option>
</bit-filter-menu>
```

| Component            | Purpose                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `bit-filter-menu`    | Chip trigger + popover; owns the selection (`multiple` for multi).                                                             |
| `bit-filter-toggle`  | Single on/off chip (no menu); boolean value; `iconActive` swaps the icon while active.                                         |
| `bit-filter-option`  | A selectable row with a radio/checkbox indicator; shows a count in a table (or an explicit `count`). Nests via literal markup. |
| `bit-filter-section` | A labelled, optionally collapsible group of options; shows a count berry of its selected options.                              |
| `bit-filter-divider` | A vertical rule for separating groups of chips in the chip row.                                                                |

### Sections

When a menu has several `bit-filter-section`s, set `collapsible` on each and separate them with a
`bit-filter-option-divider`.

### Value

A chip isn't a form control: it has no `ngModel` or `formControlName` binding and owns its selection. Its value is
exposed under its `key`: a single value for single-select, an array for `multiple`. Sections group
options for display only; they all feed the chip's one selection.

The chip label is `placeholderText`, or `placeholderText: unsetLabel` while nothing is selected.
While active, the chip shows a clear (`x`); a `multiple` chip also gets a sticky **Clear** button at
the bottom of its menu.

### Option icon tiles

An option can render a leading `bit-icon-tile`: pass an `iconTile` config and the chip draws it at
`size="xs"`.

```html
<bit-filter-menu key="type" placeholderText="Type" multiple>
  <bit-filter-option [value]="'login'" [iconTile]="{ icon: 'bwi-globe', variant: 'brand' }">
    Login
  </bit-filter-option>
</bit-filter-menu>
```

- Use a tile on every option in a chip, or on none of them. On a single-select chip, the
  auto-injected "All" row has no tile.
- A disabled option's tile renders in the `gray` family and ignores any custom `color`.

### Chip icon

`icon` puts a leading glyph on the chip, and beside the filter's row in the responsive dialog. Set
it on every `multiple` chip.

### Disabled chips

Pass the reason a chip is disabled through `disabledTooltip`. It's the chip's only tooltip, shown
while the chip is disabled.

```html
<bit-filter-toggle
  key="favorites"
  [label]="'favorites' | i18n"
  [disabled]="noFavorites()"
  [disabledTooltip]="favoritesDisabledTooltip()"
></bit-filter-toggle>
```

Bind a string that empties when the reason no longer applies
(`computed(() => noFavorites() ? t("favoritesFilterTooltip") : "")`).

### In-menu search

A chip with more than ten options renders a `bit-search` at the top of its menu; never project your
own. It hides options whose label doesn't match, collapses a `bit-filter-section` whose options are
all hidden, and shows a "no matching items" message when nothing matches. The term resets when the
menu closes.

Set `searchable` to show the search however few options the chip has, e.g. so related chips in one
toolbar all offer it.

### Long lists

Set `virtualized` on a `multiple` chip whose list can grow to hundreds or thousands of options, such
as an organization's collections. It renders only the rows in view, in the popover and in the
responsive dialog. It has no effect on a single-select chip.

```html
<bit-filter-menu
  key="collection"
  placeholderText="Collections"
  multiple
  virtualized
  [options]="collections()"
></bit-filter-menu>
```

### Long labels

Option and section labels truncate and get a tooltip with the full text automatically. The chip's
own label doesn't, so keep it short enough to read in place.

### Menu size

The menu is at least 288px wide, at most 512px wide and at most 384px tall, then scrolls. Design
specifies a 280px default width, 400px maximum width and 600px maximum height; the component
doesn't do this yet.

### Small screens

Inside `bit-table-toolbar`, the chips collapse into one button that opens a filter dialog when the
toolbar is 640px wide or less, or the chips don't fit. Design specifies a full-width bottom sheet,
anchored to the bottom of the page, whenever the viewport is below 640px; the component switches by
toolbar width instead.

### Driving a table

On their own, chips only track their selection. Project one into a `bit-table-v2` and it registers
itself: its value lands in `table.filterValues()` under its `key`, where the table's
`filter(row, values)` reads it. See [Table V2 › Filtering](?path=/docs/component-library-table-v2--docs).

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002012-11837)

## Content

- Keep chip labels (`placeholderText`, toggle `label`) short enough to read in place; they don't
  truncate.
- `disabledTooltip` says why the chip is unavailable. Pass an already-localized string.
- [confirm: draft] Name a chip for what it filters, as a noun ("Type", "Vault"), and use "All" for
  `unsetLabel`.

## Accessibility

Option labels, tooltips, option tiles and the dismiss buttons on collapsed chips are handled by the
component. What you're responsible for:

- **A reason on disabled chips.** `disabledTooltip` becomes the trigger's accessible description,
  so keyboard and screen reader users hear why the chip is unavailable, not just that it is.
- **A readable chip label.** It's the chip's accessible name.

## Why

### A tile on every option, or none

A partial set leaves the labels ragged. The tile is decorative; the option label carries the
meaning.

### An icon on every multi-select chip

When the toolbar collapses, each selection of a multi-select becomes its own dismissible chip named
for the option alone ("Login", not "Type: Login"). The icon is what ties those chips back to their
filter. Screen readers get the filter's name from each chip's dismiss button, so the icon stays
decorative. [confirm: raise it when a filter has no fitting icon.]

### No `ngModel`

The chip is the single owner of its selection, so a host like `bit-table-v2` can read every chip's
value by `key`. The table also seeds chips from its `filters` input or the URL (`queryParam`) and
writes their values back to the URL. Raise it if a filter must sync with other state.
