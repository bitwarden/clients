## Columns

Column options go on `<bit-column>`. The header is a plain `<bit-header-cell>`, which can hold an
icon or other markup.

### Column sizing

Set `width` on `<bit-column>`. Use widths that don't depend on content, so columns stay aligned
across rows:

- **`"1fr"`** (the default): an equal share of the leftover space.
- **A fixed length:** `"120px"`, `"20rem"`.
- **`minmax(min, max)`:** a bounded fluid column, such as `"minmax(240px, 1fr)"`.

`fr` columns split what fixed columns leave. Cells truncate by default, so a narrow column shows an
ellipsis instead of widening the table. If fixed widths add up to more than the table can show, it
scrolls horizontally.

Don't use `max-content`, `min-content` or `auto`. They're measured per row, so columns drift out of
alignment, and they don't work with [virtual scrolling](#virtual-scrolling).

The selection checkbox column is a fixed `56px`. If no visible column can grow, the first visible
column's max becomes `1fr` so rows still fill their width.

Design's widths, each including `16px` cell padding per side:

- **Primary (first) column:** `"minmax(240px, 480px)"`.
- **Text column:** `"minmax(176px, 400px)"`.
- **Chip or badge column:** up to `280px`.
- **Action column:** fixed. See [Sizing action columns](#sizing-action-columns).

Design also sizes columns by their content: a text column's minimum is its header width when the
values are shorter, a chip column hugs its longest chip, and the primary column shrinks last. The
component doesn't do this yet. Design notes its default column sizing is still being refined.

### Columns without a data field

For columns that don't map to a field, such as actions, name them with the second type parameter.
`let row` is still typed as the row:

```ts
const table = defineTable<User, "actions">(users);
```

```html
<bit-column>
  <bit-header-cell><span class="tw-sr-only">Options</span></bit-header-cell>
  <bit-cell *bitCellDef="table.columns.actions; let row">
    <button
      type="button"
      bitIconButton="bwi-ellipsis-v"
      [label]="'Options for ' + row.name"
    ></button>
  </bit-cell>
</bit-column>
```

### Sizing action columns

Action columns have a fixed width set by their buttons; don't make them resize. Buttons don't shrink
or truncate, so size the column for the buttons plus the cell's padding: `16px` each side, and `8px`
before the `end` slot.

| Column content                          | `slot="end"` | Default slot |
| --------------------------------------- | ------------ | ------------ |
| One icon button (`40px`)                | `80px`       | `72px`       |
| One `size="small"` icon button (`32px`) | `72px`       | `64px`       |

For more buttons in the `end` slot, add each one's width plus `8px`. Size text buttons for their
longest translation, not the English label.

### Row actions

Use up to three icon buttons per row, or text buttons for primary row actions. A link or a switch
also works as a row action. Keep trailing actions visible; don't hide them behind hover with
`bitHoverReveal`.

### Reordering and hiding columns

`displayedColumns` is the ordered list of columns to show. A column renders only if listed, in the
listed position. Bind a signal to change it at runtime. Omit it to show every column in declaration
order.

```html
<bit-table-v2 [tableDef]="table" [displayedColumns]="['name', 'id']">…</bit-table-v2>
```

### Letting the user choose columns

Offer this only when the table has more than three columns. Mark a column `removable` and give it a
`label` for the Customize dialog. The table also needs a unique `stateKey`, registered in
`TABLE_STATE_KEYS` (`table-state-keys.ts`), to store the user's choice. A Customize button then
appears in the toolbar.

```html
<bit-table-v2 [tableDef]="table" stateKey="vaultItems">
  <bit-table-toolbar>
    <bit-search [placeholder]="'search' | i18n"></bit-search>
  </bit-table-toolbar>

  <bit-column sortable>
    <bit-header-cell>{{ "name" | i18n }}</bit-header-cell>
    <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
  </bit-column>

  <bit-column removable [label]="'email' | i18n" sortable>
    <bit-header-cell>{{ "email" | i18n }}</bit-header-cell>
    <bit-cell *bitCellDef="table.columns.email; let row">{{ row.email }}</bit-cell>
  </bit-column>
</bit-table-v2>
```

- A `removable` column without a `label` stays visible.
- `displayedColumns` decides which columns are available; the user hides a subset of those.
- Not offered in `list` presentation.
- Leave the row's identity column and any action columns unmarked, so the table can't be emptied.

### Reusable columns

A `<bit-column>` finds its table even from inside another component's template, so you can move a
column into its own component. Pass the model in for typed references:

```ts
@Component({
  selector: "demo-status-column",
  imports: [BitColumnComponent, BitCellDefDirective, BitHeaderCellComponent, BitCellComponent],
  template: `
    <bit-column sortable>
      <bit-header-cell>Status</bit-header-cell>
      <bit-cell *bitCellDef="table().columns.status; let row">{{ row.status }}</bit-cell>
    </bit-column>
  `,
})
class DemoStatusColumnComponent {
  readonly table = input.required<TableDef<User>>();
}
```

```html
<bit-table-v2 [tableDef]="table">
  …
  <demo-status-column [table]="table" />
</bit-table-v2>
```

### Sorting

Add `sortable` to a column to sort on header click. The first click sorts in the column's
`defaultSort` direction, or ascending if it has none; later clicks flip the direction. Design
specifies descending on the first click; the component doesn't do this yet.

Set the initial sort with `defaultSort`; design's default order is `"desc"`. If several columns set
it, the first wins.

For a custom comparison, pass a `sortFn` that returns the ascending order. The table applies the
direction:

```ts
sortByName = (a: User, b: User) => a.name.localeCompare(b.name);
```

```html
<bit-column sortable [sortFn]="sortByName">…</bit-column>
```

Bind `[(sort)]` to a `SortState` signal (`{ column, direction }`) to read or set the sort, such as to
persist and restore it.

### Cell content layout

`<bit-cell>` has slots for richer cells: a leading icon or tile (`slot="start"`), the title (default
slot), a subtitle (`slot="secondary"`) and a trailing control (`slot="end"`). Empty `secondary` and
`end` slots are hidden. Leave `truncate` on: cell text truncates rather than wraps.

```html
<bit-cell *bitCellDef="table.columns.name; let row">
  <bit-icon-tile slot="start" icon="bwi-globe" size="sm" />
  {{ row.name }}
  <span slot="secondary">{{ row.email }}</span>
</bit-cell>
```

For the leading element in the first column:

- **Icon tile:** a generic item or data type, such as a shared folder, a Send type, or an item with
  no favicon.
- **Favicon:** a web-based vault item with a site icon. Fall back to the matching icon tile.
- **Avatar:** a member or other person.
- **None:** when it doesn't help users recognize the row.

Design specifies a "+N" chip when chips or badges overflow a cell, opening a popover with the rest,
and nested rows with an expand toggle for items like shared folders. Both are designed, not built
yet.

### Form controls in cells

Keep cell form controls in a `FormRecord` keyed by row id. See the form controls example.
