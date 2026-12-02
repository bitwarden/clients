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

The header checkbox selects the filtered rows, and only the current page when paginated. Design
specifies the header checkbox toggles every row in the table; the component doesn't do this yet.
Selection needs columns; it does nothing in a presentational table.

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
