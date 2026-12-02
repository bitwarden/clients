## Side nav

`bit-side-nav` is the persistent navigation on the left of the web and desktop apps. From top to
bottom it holds the nav logo, the product switcher, sections of nav items, and the account footer.

### Color variant

- **`primary`** (blue): Password Manager on web and desktop, and Secrets Manager on web.
- **`secondary`** (grey): Admin Console and Provider Portal on web.

### Parent items

A top-level item that's the parent of several pages expands and collapses its children instead of
navigating. With the `VFO1Foundation` flag on, the component does this for a top-level
`bit-nav-group` and uses its `route` only to expand it and mark it active. With the flag off, a
group with a `route` navigates when clicked, so leave `route` off a parent group to match the
design.

Nested groups get their own expand toggle, separate from the item, so users can expand a parent
without navigating. When any child in a group has children of its own, the component indents its
siblings to keep the group aligned.

### Leading elements

Top-level items take an `icon` or a `bit-icon-tile`. Use one kind per section; don't mix icon tiles
and icons. When the nav is collapsed, top-level items show only their leading element.

### Trailing elements

Use `slot="end"` on a nav item for contextual indicators and actions: an action chip (such as
upgrade to Premium), a count or dot berry, short text, a small icon button, or a static icon.

For a dismissible, high-level call to action, such as upgrading to Premium, use a callout. Never
show more than one callout in the nav at a time.

### Width and collapsing

Users can drag the nav's edge to resize it, between 240px and 600px (296px by default). Dragging
past the minimum snaps it to collapsed, and resizing is off on touch devices. All of this is
handled by the component.

The nav collapses when the main content wouldn't have room beside it. Design specifies collapsing
by default at 1024px (`lg`) and below; the component doesn't do this yet.
