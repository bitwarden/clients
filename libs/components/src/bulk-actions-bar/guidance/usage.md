## Usage

Use the bulk actions bar to apply the same operation to several selected items at once, such as
adding items to a group, sending invitations, revoking access or resetting settings. Don't put
actions that only apply to one item in the bar; use per-row controls, such as an overflow menu or
inline buttons.

The bar appears when at least one item is selected and hides when the selection is cleared. It sits
fixed at the bottom of the screen, in front of the table, so users can keep scrolling.

### Declaring actions

Project one `<bit-bulk-action>` per action. It renders nothing itself; the bar reads its inputs and
renders the button. Every action needs an icon, which is all that shows when space is tight.

```html
<bit-bulk-actions-bar [selectedCount]="selectedCount()" (clear)="clearAll()">
  <bit-bulk-action [action]="move" icon="bwi-folder" label="Move" />
  @if (!allReadOnly()) {
  <bit-bulk-action [action]="delete" icon="bwi-trash" label="Delete" />
  }
</bit-bulk-actions-bar>
```

Put the click logic in the `[action]` callback. `<bit-bulk-action>` has no `(click)` event.

### Unavailable actions

If an action doesn't apply to the current selection, don't render it; don't disable it. When no
`<bit-bulk-action>` is rendered, the bar shows "No actions available" in place of the buttons,
whatever additional actions there are.

### Order

Declare actions most important first. When labels collapsing to icons isn't enough, the bar moves
actions into the overflow menu starting from the last one. An action in the menu keeps its
callback, disabled state, icon and label.

### Clearing the selection

The bar always shows a **Clear** button after the selection count. Bind `(clear)` to reset your
selection, usually with `SelectionModel.clear()`.

### Additional actions

Project `<bit-bulk-additional-action>` for actions that only appear in the overflow menu. The icon
is optional for these. The menu opens above the bar.

Put destructive, irreversible and lower-priority actions in the menu. A destructive action can stay
in the bar when it's the main action, such as "Permanently delete" for items in the trash.

Give destructive actions `variant="danger"`, so they show in red whenever they're in the overflow
menu.

In the menu, actions that didn't fit in the bar come first, then a divider, then additional
actions.

```html
<bit-bulk-additional-action [action]="share" icon="bwi-share" label="Share" />
<bit-bulk-additional-action [action]="export" label="Export" />
<bit-bulk-additional-action [action]="delete" icon="bwi-trash" label="Delete" variant="danger" />
```

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40000866-44004)
