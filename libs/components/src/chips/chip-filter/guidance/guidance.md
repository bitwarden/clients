## Usage

`bit-chip-filter` is deprecated. For new filters, use
[`bit-filter-menu`](?path=/docs/component-library-filter-menu--docs). It's built on the same chip
primitives, is composable, and works with `bit-table-v2`.

In existing code, `bit-chip-filter` is a single-select chip that narrows a list or table by
predefined options. To compare chip types, see the
[Chip overview](?path=/docs/component-library-chips--docs).

### Options

Pass options through `options`. An option can set an icon, an icon color class, or `disabled`. Pass
an array to `children` to nest options; the menu drills into each level.

```ts
protected options: ChipFilterOption<string>[] = [
  { label: "Foo", value: "foo", icon: "bwi-folder" },
  { label: "Bar", value: "bar", icon: "bwi-exclamation-triangle", iconClass: "tw-text-danger" },
  { label: "Baz", value: "baz", disabled: true },
  { label: "Parent", value: "parent", children: [{ label: "Child", value: "child" }] },
];
```

### Placeholder and value

`placeholderText` and `placeholderIcon` show while nothing is selected. Read and set the selection
with `ngModel` or `formControlName`. The chip's dismiss button clears it.

```html
<bit-chip-filter
  [options]="options"
  placeholderText="Folder"
  placeholderIcon="bwi-folder"
  [(ngModel)]="folder"
></bit-chip-filter>
```
