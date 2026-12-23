## Usage

Use `bit-chip` for values the user enters or manages as a set, such as tags, users or permissions,
where each one can be removed. For a one-off action, use `bit-chip-action`. For a row of removable
chips in limited width, use `bit-chip-group` with `dismissible`. To compare chip types, see the
[Chip overview](?path=/docs/component-library-chips--docs).

### Dismissing

The built-in dismiss button emits `dismissed`; remove the item from your collection in the handler.
It doesn't emit while the chip is inactive. Lay out a set of chips with `tw-flex tw-flex-wrap
tw-gap-2`.

```html
<div class="tw-flex tw-flex-wrap tw-gap-2">
  @for (tag of tags; track tag.id) {
  <bit-chip [label]="tag.name" startIcon="bwi-tag" (dismissed)="removeTag(tag)"></bit-chip>
  }
</div>
```

### Size

Large is the default. Use `small` only when the layout or design guidance calls for it.

### Icons

Use `startIcon` with a `bwi-*` name to add visual context, such as `bwi-user` or `bwi-folder`.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=37549-50983)

## Accessibility

The dismiss button is the chip's only focusable control, and the component names it "Remove" plus
the label. What you're responsible for:

- **Terse labels.** Set `accessibleName` when the visible label doesn't identify the value on its
  own, such as when surrounding context supplies the rest. It replaces the label in the dismiss
  button's name.
