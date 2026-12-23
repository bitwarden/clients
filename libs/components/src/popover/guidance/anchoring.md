## Anchoring

How to point a popover, coachmark or spotlight at an element. Pick by who renders the element.

### You render the element

Put `[bitPopoverAnchorFor]` (or `[bitPopoverTriggerFor]`) on it in your own template, with
`[popoverOpen]`, `[position]` and `[spotlight]` as needed.

### A component renders the element

Library components expose elements a consumer might point at as public signals, such as
`bit-table-toolbar`'s `filterButton`, `filterChips` and `filterRow(key)`. Get the component with
`viewChild` and pass the signal to `PopoverService.open`:

```ts
private readonly popoverService = inject(PopoverService);
private readonly toolbar = viewChild.required(BitTableToolbarComponent);
private readonly coachmark = viewChild.required<PopoverComponent>("coachmark");

open() {
  const ref = this.popoverService.open(this.coachmark(), this.toolbar().filterButton, {
    spotlight: true,
  });
}
```

`open` returns a `PopoverRef`. Call `close()` on it, or subscribe to `closed`, which fires however
the popover closes. The popover waits for the anchor to render and finish animating in (such as a
dialog sliding up). If the anchor goes away, the popover hides, and it reopens when the anchor
returns. Don't add your own polling or timeouts.

### The component doesn't expose the element

Add an accessor to that component, in its own pull request before the feature that uses it:

- A template reference variable plus a public `viewChild(…, { read: ElementRef })`.
- For items rendered from a list, a method returning `Signal<ElementRef<HTMLElement> | undefined>`
  for a key, like the toolbar's `filterRow(key)`.
- For elements in a dialog the component opens, a method that reads through the `DialogRef`'s
  `componentInstance`.

To move `[bitPopoverAnchorFor]` from a component's host onto an element inside it, the component
can provide `PopoverElementProvider`.

### The two components can't reach each other

If the code opening the popover can't get the target's component with `viewChild` (for example a
page and the app's tab bar), have the target's owner register the component instance in a small
service the opener injects. Then read the accessor from it.

### Never

- Find an anchor with `document.querySelector`, `closest`, or `data-*` or class selectors.
- Add a `data-*` attribute to a library component so feature code can select it.
- Poll with `setTimeout` or an interval for the anchor to appear.

`data-spotlight-host` and `data-spotlight-target` are not a precedent. They move the ring onto a
child of an anchor the library component already owns; they aren't a way to find anchors.

### Block-level anchors

The spotlight tracks the anchor's size with a `ResizeObserver`, which
[the spec excludes from inline elements](https://www.w3.org/TR/resize-observer/#intro). Put
`[bitPopoverAnchorFor]` on a block-level element.
