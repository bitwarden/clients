## Usage

Use a table for a collection of items that share the same attributes, where users compare, sort or
act on individual rows, such as vault items, members or groups.

Use `bit-table-v2` for any new table of records. Sorting, filtering, selection, pagination, loading
and empty states, and virtual scrolling are built in. The legacy `bit-table` is deprecated; see
[Migrating from V1](?path=/docs/component-library-table-v2-migrating-from-v1--docs) to move an
existing table over.

For a simple static table, use [presentational mode](#presentational-tables).

Don't use it for:

- A single item, simple key-value pairs, or content that doesn't benefit from a data-focused
  structure. Use a detail panel or a list.
- Page or form layout that only looks like a grid. Use Tailwind grid classes. [confirm]
- Browser extension views. A table's wide structure doesn't fit the extension's limited space.
  `presentation="list"` renders the rows as a list instead of a grid. [confirm: is list
  presentation acceptable in the popup, given design says to avoid tables in the extension?]
- Item-style lists, such as a vault list, in production. `presentation="list"` is beta; use
  `bit-item-group` until it's stable. The browser popup's vault list still uses `bit-item-group`,
  with the table-based list behind a feature flag.

### Quick start

Define the table in your component with `defineTable`, passing a signal of rows. Use a writable
signal and call `.set()` to change the data; wrap a static array in `signal(...)`.

```ts
type User = { id: number; name: string; email: string };

class UserListComponent {
  protected readonly table = defineTable<User>(this.users);
}
```

Then declare one `<bit-column>` per column, each with a `<bit-header-cell>` and a `*bitCellDef` cell:

```html
<bit-table-v2 [tableDef]="table">
  <bit-column sortable defaultSort="desc">
    <bit-header-cell>Id</bit-header-cell>
    <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
  </bit-column>
  <bit-column sortable>
    <bit-header-cell>Name</bit-header-cell>
    <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
  </bit-column>
  <bit-column>
    <bit-header-cell>Email</bit-header-cell>
    <bit-cell *bitCellDef="table.columns.email; let row">{{ row.email }}</bit-cell>
  </bit-column>
</bit-table-v2>
```

`table.columns.<field>` is typed from `User`, so a typo fails to compile, and `let row` is a typed
`User`. A column without `*bitCellDef` doesn't render.

The paginator, toolbar and bulk actions bar are projected inside `<bit-table-v2>`, not placed beside
it. To read the table's state (such as `filterValues()` or `filtered()`) from the template, use a
`#t="bitTableV2"` reference.

### Loading

Bind `loading` (for example to a resource's `isLoading()`) to show skeleton rows, and `loadingRows`
for how many. Give a column a custom skeleton with a `*bitCellLoading` cell; others get a default.
Loading takes precedence over the empty state.

```html
<bit-table-v2 [tableDef]="table" [loading]="usersResource.isLoading()" [loadingRows]="5">
  <bit-column>
    <bit-header-cell>Name</bit-header-cell>
    <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
    <bit-cell *bitCellLoading><bit-skeleton-text class="tw-w-3/4" /></bit-cell>
  </bit-column>
</bit-table-v2>
```

### Empty state

When no rows render, from empty data or a filter that excludes everything, the table shows a default
`bit-status-lockup` message. Replace it by projecting `slot="empty"`:

```html
<bit-table-v2 [tableDef]="table">
  <div slot="empty" class="tw-p-10 tw-text-center tw-text-muted">No items found</div>
  <bit-column>…</bit-column>
</bit-table-v2>
```

### URL sync

Set `queryParam` to a prefix and the table mirrors its filters, sort and page to the URL, so a view
can be shared and survives a reload. On load, the URL wins over `filters` and `defaultSort`. Default
or inactive values leave no param behind.

```html
<bit-table-v2 [tableDef]="table" [filter]="filter" queryParam="items">…</bit-table-v2>
<!-- ?items.type=login&items.favorite=true&items.sort=name&items.direction=asc&items.page=2 -->
```

- Give each table on a page its own prefix.
- Don't give a filter chip a reserved key: `sort`, `direction`, `page` or `pageSize`.
- Values are read back by shape (`true`/`false` become booleans, integers become numbers, a repeated
  key becomes an array). A literal `"true"` string or a numeric-string id won't round-trip.
- It needs a router. Without one, such as in a dialog, it does nothing.

### Presentational tables

For a simple table with no sorting, filtering, selection or virtualization, skip the model and
columns, and project one `<bit-header-row>` and your own `<bit-row>`s:

```html
<bit-table-v2>
  <bit-header-row>
    <bit-header-cell>Id</bit-header-cell>
    <bit-header-cell>Name</bit-header-cell>
  </bit-header-row>
  @for (r of items(); track r.id) {
  <bit-row>
    <bit-cell>{{ r.id }}</bit-cell>
    <bit-cell>{{ r.name }}</bit-cell>
  </bit-row>
  }
</bit-table-v2>
```

Columns share the width equally. Don't mix this with `<bit-column>` in one table: projecting any
column switches the table to column mode. If you need any built-in feature, use columns.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002242-33962)

## Content

- **Column headers.** 1–2 words, sentence case, short and scannable. Don't truncate a header; if
  it's too long, abbreviate it or restructure the column.
- **Cell text.** Truncate, don't wrap, when it's wider than the column. Design specifies a tooltip
  with the full value on hover; the cell doesn't add one yet.
- **Missing values.** Show an em dash (—), not a blank cell.
- **Toolbar and bulk action labels.** Specific and action-oriented: "Mark critical", not "Update".

## Accessibility

Sort buttons set `aria-sort` and `aria-pressed`, rows show a focus ring when anything inside is
focused, and the selection checkboxes are labelled. What you're responsible for:

- **Column headers.** Give every column except the selection checkbox a text header. A trailing
  action column with no visible header still needs screen reader text: "Options".
- **Repeated row actions.** Label each one with its row: "Edit Netflix", not "Edit".
- **Cell structure.** Don't span data across cells.
- **Checkbox labels.** If a row needs more context than the default checkbox label, override it in
  the cell template.
- **List presentation.** Put `data-fvw-target` on the focusable element in the cell and remove its
  own `focus-visible:` ring.

## Why

If one of these reasons doesn't hold for your task, follow the rule and flag the mismatch. Don't
quietly work around it.

### Selection `max`

Bulk actions often cost something per row: a permission check, a payload entry, or a server batch
limit. The cap applies to the selection itself, so the checkboxes always show what the action will
act on. Assumes acting on each row has a cost or limit. Raise it when the action costs nothing per
row (leave `max` off), or users regularly need more rows than the cap allows.

### Action column widths

Buttons don't shrink, and a narrower column clips their focus rings at the cell edge. Assumes `16px`
cell padding on each side and an `8px` gap before `slot="end"`. Raise it when cell padding changes,
which makes the width table wrong.

### Selection persists across pages

Users select rows on several pages and act on them together, which matches common client-side
tables. Assumes the bulk action shows the total and destructive actions confirm with the count, since
some selected rows aren't on screen. Raise it when a destructive action could act on off-screen rows
without that confirmation.

### No grouping with a paginator

It's a gap, not a design rule: grouping with pagination isn't implemented yet. The table throws an
error when it has both a `<bit-row-group>` and a `<bit-table-paginator>`.
