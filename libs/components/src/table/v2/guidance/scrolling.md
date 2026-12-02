## Scrolling and the sticky header

By default the table grows to fit its rows and scrolls with the page. To scroll the body inside the
table with the header pinned, set `height`:

- **`height="fill"`:** fill the parent's height. The parent must have a resolved height, or the
  table collapses. The usual parent is a
  [`bit-page`](?path=/docs/component-library-layout-page--docs) body, which makes the table fill the
  main content area:

  ```html
  <bit-page>
    <bit-table-v2 [tableDef]="table" height="fill">…columns…</bit-table-v2>
  </bit-page>
  ```

- **`[height]="N"`:** cap the body at `N` rows (at least 4). Only for virtualized tables; otherwise
  it does nothing. For a non-virtualized table, use `"fill"` inside a container with a set height.

When a `"fill"` table is the page's main scrolling content, also set `scrollLayoutHost`. It makes
the table body the page's scroll region, like `bitScrollLayoutHost`, so features that follow that
region, such as `bitCollapseOnScroll` and scroll position restore, follow the table. Use it only with
`"fill"`. The browser popup's vault list and the Send table both set it.

### Virtual scrolling

For large data sets, set `virtualRowHeight` (the row height in px) so only visible rows render. It
needs a bounded `height`, a row count or `"fill"`, or no rows render.

```html
<bit-table-v2 [tableDef]="table" [virtualRowHeight]="64" [height]="6" [trackBy]="trackById">
  …columns…
</bit-table-v2>
```

Give columns fixed `width`s and set `trackBy` to keep row identity stable when data changes.
