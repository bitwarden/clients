## Why

If one of these reasons doesn't hold for your task, follow the rule and flag the mismatch. Don't
quietly work around it.

### Selection `max`

Bulk actions often cost something per row: a permission check, a payload entry, or a server batch
limit. The cap applies to the selection itself, so the checkboxes always show what the action will
act on. Assumes acting on each row has a cost or limit. Raise it when the action costs nothing per
row (leave `max` off), or users regularly need more rows than the cap allows.

### Action column widths

Buttons don't shrink, and a narrower column clips their focus rings at the cell edge. Assumes `16px`
cell padding on each side and an `8px` gap before `slot="end"`. Raise it when cell padding changes,
which makes the width table wrong.

### Select-all covers only the current page

Design specifies select-all toggles every row in the table, so this is the component's behavior, not
a design rule. [confirm: reason. Likely: so select-all never picks rows the user can't see.]
Whether the selection survives a page change is still open (CL-1402); record the decision and its
reason here once Design decides. Raise it when a destructive bulk action could reach rows on other
pages.

### No grouping with a paginator

It's a gap, not a design rule: grouping with pagination isn't implemented yet. The table throws an
error when it has both a `<bit-row-group>` and a `<bit-table-paginator>`.
