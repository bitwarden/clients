## Why

### Chips are passed as data

The group renders each item twice, once in the row and once in the overflow popover. Describing
items as data lets it build both from one source. Raise it if you need chip content that an item
can't describe.

### No item limit

There's no `maxItems` input. Sizing is measured, so the number of visible chips follows the
container's width. [confirm: reason not written down. Likely: a fixed count either wastes space or
overflows in a table cell. Raise it when a design needs a fixed count regardless of width.]

### One size per group

A row of mismatched chip heights isn't a supported design, so `size` lives on the group.
[confirm: assumes every chip in a row has the same weight. Raise it if a design mixes sizes in one
row.]
