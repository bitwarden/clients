## Usage

Use the bulk actions bar for actions on a set of selected items, such as rows in a table.
[confirm: for actions on a single item, use the item's own menu or buttons instead.]

### Declaring actions

Project one `<bit-bulk-action>` per action. It renders nothing itself; the bar reads its inputs and
renders the button. Every action needs an icon, which is all that shows when space is tight.

```html
<bit-bulk-actions-bar [selectedCount]="selectedCount()" (clear)="clearAll()">
  <bit-bulk-action [action]="move" icon="bwi-folder" label="Move" />
  <bit-bulk-action [action]="delete" icon="bwi-trash" label="Delete" [disabled]="allReadOnly()" />
</bit-bulk-actions-bar>
```

Put the click logic in the `[action]` callback. `<bit-bulk-action>` has no `(click)` event.

### Order

Declare actions most important first. When labels collapsing to icons isn't enough, the bar moves
actions into the overflow menu starting from the last one. An action in the menu keeps its
callback, disabled state, icon and label.

### Clearing the selection

The bar always shows a **Clear** button after the selection count. Bind `(clear)` to reset your
selection, usually with `SelectionModel.clear()`.

### Additional actions

Project `<bit-bulk-additional-action>` for actions that only appear in the overflow menu. The icon
is optional for these. In the menu, actions that didn't fit in the bar come first, then a divider,
then additional actions.

```html
<bit-bulk-additional-action [action]="share" icon="bwi-share" label="Share" />
<bit-bulk-additional-action [action]="export" label="Export" />
```
