## List presentation

**Beta.** List presentation and grouping are still changing, with known gaps. Prefer the default
`table` presentation in production for now.

Set `presentation="list"` to drop the table grid and wrap each row in a
[`bit-item`](?path=/docs/component-library-item--docs) card. Sorting, filtering, selection and
pagination work the same. The column header row stays for screen readers but is visually hidden. Use
it where an item-style list fits better than a dense grid; the
[cell slots](#cell-content-layout) give the same layout as `bit-item`.

```html
<bit-table-v2 [tableDef]="table" presentation="list">…columns…</bit-table-v2>
```

The card owns the row's background, border, hover and focus ring. Put `data-fvw-target` on the
focusable element in your cell, and drop that element's own `focus-visible:` ring:

```html
<bit-cell *bitCellDef="table.columns.name; let row">
  <button type="button" data-fvw-target (click)="select(row)">{{ row.name }}</button>
</bit-cell>
```

### Grouping

Project `<bit-row-group>`s to split rows into labeled sections. A row joins the first group, in
declaration order, whose `match` predicate returns `true`. The content is the header label; the row
count is added automatically.

```html
<bit-table-v2 [tableDef]="table" presentation="list">
  <bit-column>
    <bit-header-cell>Name</bit-header-cell>
    <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
  </bit-column>

  <bit-row-group [match]="isLogin">Logins</bit-row-group>
  <bit-row-group [match]="isCard">Cards</bit-row-group>
</bit-table-v2>
```

- Rows no group claims render in a headerless block at the end.
- `collapsible` makes the header a toggle (open by default).
- `description` adds text under the header. With virtual scrolling it's clamped to two lines, so
  keep it short. Top-level groups only.
- Empty groups are hidden. Set `hideOnEmpty` to `false` to keep the header and description, so the
  description stands in for the missing rows (such as the extension's "Save a login item for this
  site to autofill" tip). Top-level groups only; empty nested groups always hide.
- Groups nest one level deep. Deeper nesting is ignored.

Grouping only works in `list` presentation, and not with a paginator. It works with
[virtual scrolling](#virtual-scrolling).
