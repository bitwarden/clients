## Usage

`bit-table` is deprecated. Use [`bit-table-v2`](?path=/docs/component-library-table-v2--docs) for new
tables, and see [Migrating from V1](?path=/docs/component-library-table-v2-migrating-from-v1--docs)
to move an existing table over. This page is for maintaining existing tables.

A table is `bit-table` with a `header` container, a `body` template, and `bitCell` on each header
and data cell:

```html
<bit-table>
  <ng-container header>
    <tr>
      <th bitCell>Header 1</th>
      <th bitCell>Header 2</th>
    </tr>
  </ng-container>
  <ng-template body>
    <tr bitRow>
      <td bitCell>Cell 1</td>
      <td bitCell>Cell 2</td>
    </tr>
  </ng-template>
</bit-table>
```

### Guidelines

- Don't span data across cells.
- When a cell holds an interactive element, make the whole cell trigger the action, not just the
  element.
- For bulk actions, put a three-dot menu in the header. It lists only the actions that apply to the
  selected items. Each row's own menu still acts on that row alone.

### Data source

Pass a `TableDataSource` to `dataSource` rather than iterating an array yourself; it handles sorting
and filtering. The body template gets the rows as `let-rows$`:

```ts
const dataSource = new TableDataSource<T>();
dataSource.data = data;
```

```html
<bit-table [dataSource]="dataSource">
  <ng-container header>
    <tr>
      <th bitCell bitSortable="id" default>Id</th>
      <th bitCell bitSortable="name">Name</th>
    </tr>
  </ng-container>
  <ng-template body let-rows$>
    <tr bitRow *ngFor="let r of rows$ | async">
      <td bitCell>{{ r.id }}</td>
      <td bitCell>{{ r.name }}</td>
    </tr>
  </ng-template>
</bit-table>
```

### Sorting

Add `bitSortable="<field>"` to a header cell to sort by that field on click. Mark the initial sort
column with `default` (or `default="desc"`). For a custom comparison, pass `fn`:

```ts
const sortFn = (a: T, b: T) => (a.id > b.id ? 1 : -1);

// Direction aware
const sortByName = (a: T, b: T, direction?: SortDirection) => {
  const result = a.name.localeCompare(b.name);
  return direction === "asc" ? result : -result;
};
```

### Filtering

Set `filter` on the data source to a predicate, or to a string for a basic match against each row's
property values:

```ts
dataSource.filter = (data) => data.orgType === "family";
dataSource.filter = "search value";
```

### Virtual scrolling

Use `bit-table-scroll` for any table with a significant amount of data. Instead of `*ngFor`, give it
a `bitRowDef` template. `rowSize` is the row height in px and is required; if rows vary in height,
set an explicit row height and align content vertically.

```html
<bit-table-scroll [dataSource]="dataSource" rowSize="47">
  <ng-container header>
    <th bitCell bitSortable="id" default>Id</th>
    <th bitCell bitSortable="name">Name</th>
  </ng-container>
  <ng-template bitRowDef let-row>
    <td bitCell>{{ row.id }}</td>
    <td bitCell>{{ row.name }}</td>
  </ng-template>
</bit-table-scroll>
```

Don't wrap a table in `cdk-virtual-scroll-viewport` with `bitScrollLayout`; that pattern is
deprecated in favor of `bit-table-scroll`.

## Accessibility

- **Headers.** Always include a row or column header so screen readers can give the data context.
- **Repeated actions.** Make each one unique by naming its row. If there are several "Edit" buttons,
  a screen reader should hear "Edit, Netflix" for the Netflix row.
