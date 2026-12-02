## Pagination

Paginate when users work through the list in sections rather than one long scroll:

- **They need a stable sense of place.** "That member was on page 3" survives; a position in a
  virtual scroll doesn't.
- **They audit or review every row**, such as confirming access or offboarding in Members.
- **Row actions carry consequences.** A fixed page keeps rows from shifting under the cursor as new
  items load.

Project a `<bit-table-paginator>` to page the rows. It shows the row range, a page-size select,
previous and next buttons, and a page input.

```html
<bit-table-v2 [tableDef]="table">
  …columns…
  <bit-table-paginator [pageSize]="10" [pageSizeOptions]="[10, 25, 50, 100]" />
</bit-table-v2>
```

Keep the default page sizes: 10, 25, 50 and 100.

Design specifies hiding the paginator until there are more rows than fit on the screen; the
component doesn't do this yet.

By default the table pages its own filtered and sorted rows, and the total is the filtered row
count. Bind `[(pageIndex)]` and `[(pageSize)]` to persist or restore the page.

Don't combine a paginator with [virtual scrolling](#virtual-scrolling) or with grouping.

### Server-side pagination

Set `length` on the paginator to the total count. The table then stops slicing, so the data should
hold only the current page, fetched with the paginator's `pageIndex` and `pageSize`:

```html
<bit-table-paginator [length]="totalCount" [(pageIndex)]="page" [pageSize]="10" />
```

### Range label

To show which rows are on screen, pass a `rangeLabel` function to `<bit-table-toolbar>`. It gets the
current page's `start`, `end` and `total`, and returns the text shown at the end of the filter row in
place of "N items". Build it from i18n messages; you choose the noun, its plural forms and the empty
case (`total` is 0).

```ts
import { TableRowRange } from "@bitwarden/components";

protected readonly rangeLabel = ({ start, end, total }: TableRowRange) => {
  if (total === 0) {
    return this.i18nService.t("memberCount", "0");
  }
  if (total === 1) {
    return this.i18nService.t("memberCountSingular");
  }
  return this.i18nService.t("memberRangeOfTotal", `${start}`, `${end}`, `${total}`);
};
```

```html
<bit-table-v2 [tableDef]="table">
  <bit-table-toolbar [rangeLabel]="rangeLabel" />
  …columns…
  <bit-table-paginator [pageSize]="10" />
</bit-table-v2>
```

The `start–end` run (such as "1–10") is emphasized and the rest is subtle. The toolbar finds the run
by its numbers, so translations can reword the label or change the separator. Without a paginator,
the range covers every filtered row.
