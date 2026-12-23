## Usage

Use `bit-nav-section` to group related items in the side nav under a heading, with an optional
leading `icon`. For a group the user can expand and collapse, use `bit-nav-group`.

When the side nav is collapsed, the heading is visually hidden and the items keep their icons in the
rail.

### Empty state

When a section has no items, put a `bit-nav-section-empty` in it with the message as content. The
close button only shows when you bind `(dismiss)`. The component only emits `dismiss`; hiding the
message and remembering that it was dismissed are up to you. The empty state is hidden while the
side nav is collapsed.

```html
<bit-nav-section label="Pinned" icon="bwi-pin">
  <bit-nav-section-empty (dismiss)="onDismiss()">
    Find a shared folder in this vault and select <b>Pin to sidebar</b> from the Options menu.
  </bit-nav-section-empty>
</bit-nav-section>
```

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002069-42448)

## Content

- Keep nav item and group labels (`text`) to one or two words, in sentence case.

[confirm: the section label and empty state aren't covered yet. Draft based on the product content
style guide:]

- Keep the section `label` to one or two words, such as "Manage". Write it in sentence case; it's
  shown uppercase for you.
- In the empty state, say how to add items to the section, in one sentence.
