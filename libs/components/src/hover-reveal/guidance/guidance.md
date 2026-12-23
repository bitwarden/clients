## Usage

`bitHoverReveal` hides an element until its nearest `bitHoverRevealContainer` is hovered or contains
keyboard focus. Use it for secondary actions on a row or group that would clutter the layout if
always shown. [confirm: when not to use. Likely: don't hide an item's main action, or the only way to
reach an action.]

```html
<div bitHoverRevealContainer>
  <span>Row content</span>
  <button type="button" bitHoverReveal bitIconButton="bwi-pencil-square" label="Edit"></button>
</div>
```

### Behavior

- The element is hidden with opacity, so it stays in the tab order and tabbing to it reveals it.
- It stays visible while it, or a control inside it, has `aria-expanded="true"` (e.g. an open menu).
- It's always visible on touch devices, which can't hover.
- Containers can nest; each one only reveals its own content.

### Nav group actions

To show a nav group's end slot action only on hover or focus, put the container on `bit-nav-group`
and the reveal on the action. Hovering or focusing the group's expanded children doesn't reveal it.

```html
<bit-nav-group text="Shared folder" bitHoverRevealContainer>
  <button
    type="button"
    slot="end"
    bitHoverReveal
    bitIconButton="bwi-ellipsis-v"
    buttonType="side-nav"
    size="xsmall"
    label="Options"
    [bitMenuTriggerFor]="menu"
  ></button>
  <bit-nav-item text="Child"></bit-nav-item>
</bit-nav-group>
```

### Boundaries

A container counts as hovered whenever the pointer is over any of its descendants. To exclude part
of it, such as a list of child rows, add `bitHoverRevealBoundary` to that region. Hover or focus
inside a boundary doesn't reveal the container's content.

```html
<div bitHoverRevealContainer>
  <div class="tw-flex">
    <span>Parent row</span>
    <button type="button" bitHoverReveal bitIconButton="bwi-pencil-square" label="Edit"></button>
  </div>
  <ul bitHoverRevealBoundary>
    <li>Hovering here doesn't reveal "Edit"</li>
  </ul>
</div>
```

## Accessibility

Hidden elements stay focusable and reveal on focus. What you're responsible for:

- **A `label` on every revealed control.** It's focusable even while hidden.
