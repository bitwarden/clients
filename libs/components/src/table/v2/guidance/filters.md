## Filtering

Filter controls (`bit-filter-menu`, `bit-filter-toggle` and `bit-search`) go inside
`<bit-table-toolbar>`, each with a `key`. The table collects their values into `filterValues()`, a
`{ key: value }` object. You supply one `filter` function, `(row, values) => boolean`, and the table
derives the visible rows, the paginator count and the "no matches" empty state from it.

Type the function's `values` parameter with your filter shape; `filterValues()` follows it. Seed
initial values with `filters`.

```ts
type Filters = { type?: ItemType; favorites?: boolean };

const table = defineTable<Member, "actions">(members);
filter = (row: Member, f: Filters) =>
  (!f.type || row.type === f.type) && (!f.favorites || row.favorite);
```

```html
<bit-table-v2 [tableDef]="table" [filter]="filter" [filters]="{ type: 'login' }">
  <bit-table-toolbar>
    <bit-filter-menu key="type" placeholderText="Type" unsetLabel="All">
      <bit-filter-option [value]="'login'">Login</bit-filter-option>
    </bit-filter-menu>
    <bit-filter-toggle
      key="favorites"
      label="Favorites"
      icon="bwi-star"
      iconActive="bwi-star-f"
    ></bit-filter-toggle>
  </bit-table-toolbar>
  <bit-column>...</bit-column>
</bit-table-v2>
```

With a client-side `filter`, each `bit-filter-option` shows how many rows match it, given the other
active filters; don't set `count`. By default the table counts each option in its own pass over the
rows. For large data sets, set `optionValues`: for each chip `key`, a function returning the values a
row holds for that chip. That chip's counts then take one pass. Values must be primitives, such as
id strings.

List a chip in `optionValues` only if `filter` matches a row holding any of the chip's selected
values, and passes every row when the chip is cleared. Otherwise the counts won't match the rows the
chip selects.

See [Filter Menu](?path=/docs/component-library-filter-menu--docs) for building the chips (sections,
nested options, in-menu search, radio and checkbox groups).

### Server-side filtering

Omit `filter`. Read `filterValues()` from a `#t="bitTableV2"` reference to build your query, pass the
filtered rows as the data, and set `count` on each option yourself, since the table can't compute it
without the full data set.

### Search

A `<bit-search>` in the toolbar becomes a filter under the `search` key automatically; it needs no
`key` or `ngModel`. Read it in your `filter`:

```ts
filter = (row: Member, f: Filters) =>
  (!f.search || row.name.toLowerCase().includes(f.search.toLowerCase())) &&
  (!f.type || row.type === f.type);
```

### Toolbar

`<bit-table-toolbar>` sits above the header row, in two rows:

- **Top row:** the search (up to about 400px wide) and any `slot="end"` controls, aligned to the end.
  When the toolbar is `sm` (640px) wide or less, the end controls get their own row.
- **Filter row:** the filter chips, then a live "N items" count. Separate groups of chips with
  `<bit-filter-divider>`. Once a filter is active, a "Clear all" button resets the filters (not the
  search).

The filter row collapses into one trigger and dialog when it no longer fits on one line, and always
at `sm` width or less, matching design's small toolbar. The toolbar's own width decides, not the
viewport's. When collapsed, active filters show as dismissible chips under the search: one chip per
single-select or toggle (`Type: Login`), and one chip per selected option of a multi-select, led by
the filter's `icon`.

```html
<bit-table-v2 [tableDef]="table">
  <bit-table-toolbar>
    <bit-search class="tw-flex-1" placeholder="Search"></bit-search>
    <button slot="end" bitButton buttonType="primary">New</button>
    <bit-filter-menu key="type" placeholderText="Type">...</bit-filter-menu>
    <bit-filter-divider></bit-filter-divider>
    <bit-filter-toggle
      key="favorites"
      label="Favorites"
      icon="bwi-star"
      iconActive="bwi-star-f"
    ></bit-filter-toggle>
  </bit-table-toolbar>
  <bit-column>...</bit-column>
</bit-table-v2>
```
