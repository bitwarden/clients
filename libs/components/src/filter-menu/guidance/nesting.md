## Nesting

Project `bit-filter-option`s inside one another to make an expandable parent. Selecting a parent
selects everything under it; a partly selected parent renders indeterminate. Parents start
collapsed; add `expanded` to start one open. Nesting requires `multiple`; a single-select chip
throws if its options nest.

```html
<bit-filter-menu key="collection" placeholderText="Collections" multiple>
  <bit-filter-option [value]="'eng'" [count]="15" expanded>
    Engineering
    <bit-filter-option [value]="'monitoring'" [count]="20">Monitoring</bit-filter-option>
    <bit-filter-option [value]="'infra'" [count]="6">
      Infrastructure
      <bit-filter-option [value]="'cicd'" [count]="2">CI/CD</bit-filter-option>
    </bit-filter-option>
  </bit-filter-option>
</bit-filter-menu>
```

### Trees built from data

Markup works when the depth is known ahead of time. For a tree of unknown depth, like a collection
or folder list, pass `options` on `bit-filter-menu` (or `bit-filter-section`) instead of projecting
markup:

```html
<bit-filter-menu key="collection" placeholderText="Collections" multiple [options]="tree">
</bit-filter-menu>
```

`tree` is a `FilterOptionNode<T>[]`; each node is `{ value, label, count?, options?, dividerBefore? }`.
A non-empty `options` input wins over any projected `bit-filter-option`s, which are then ignored.

For a pinned row that stands apart from the data, such as "All" or "No folder", make it the first
node and set `dividerBefore` on the node after it. Don't project a `bit-filter-option` alongside
`options`.
