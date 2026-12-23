## Selection

Pass a `selection` config to add a checkbox column, and listen to `(selectedChange)` for the selected
rows. Pass a stable reference (a field or getter), not an inline object literal, or the selection is
rebuilt on every change.

```html
<bit-table-v2
  [tableDef]="table"
  [selection]="selectionConfig"
  (selectedChange)="onSelected($event)"
>
  …columns…
</bit-table-v2>
```

The header checkbox selects the filtered rows on screen, which is the current page when paginated.
Selection needs columns; it does nothing in a presentational table.

### Selecting across pages

With a client-side paginator, a chevron beside the header checkbox opens a menu to select the
current page, select every filtered row across pages, or deselect all. The select-all item reads
"Select all" with the row count at the end; pass `selectAllLabel` to name the rows, such as "Select
all members".

- **Selection persists across pages.** Bulk actions can act on rows that aren't on screen. The bulk
  actions bar shows the total, and destructive actions should confirm with the count.
- **Filtering doesn't deselect.** Rows that stop matching a filter stay selected.
- **No menu with server-side pagination.** When the paginator gets `[length]`, the table only holds
  the current page, so the header is the plain checkbox and selects that page. Selecting across
  server pages is up to you.
- **`max` caps "Select all".** The menu's count is every selectable row, but the selection stops at
  the cap, keeping the first rows in sort order.

### Selecting a subset of rows

Add a `canSelect` predicate to make only some rows selectable. Other rows get no checkbox, select-all
and the indeterminate state only count selectable rows, and the predicate also applies to
programmatic selection.

```ts
protected readonly selectionConfig = { multiple: true, canSelect: this.canManage };
```

### Capping the selection

Add a `max` when acting on each selected row costs something, such as a permission check and request
payload per row, or a server batch limit. Select-all stops at the cap and the remaining checkboxes
disable, so no row looks selected that the action won't act on. At the cap, the header checkbox
reads as partial while rows remain, and clicking it clears the selection.

```ts
protected readonly selectionConfig = { multiple: true, max: 500 };
```

### Bulk actions

Project a `<bit-bulk-actions-bar>` inside the table. It shows the selected count, and its clear
button clears the selection. Design is exploring a toolbar drawer for bulk actions that replaces the
filter chips while rows are selected; the table doesn't have it yet. See
[Bulk Actions Bar](?path=/docs/component-library-bulk-actions-bar--docs).

```html
<bit-table-v2 [tableDef]="table" [selection]="selectionConfig">
  <bit-bulk-actions-bar>
    <bit-bulk-action [action]="onDelete" icon="bwi-trash" label="Delete" />
    <bit-bulk-action [action]="onArchive" icon="bwi-archive" label="Archive" />
  </bit-bulk-actions-bar>

  …columns…
</bit-table-v2>
```
