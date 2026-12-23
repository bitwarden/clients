## Usage

Use a button group to lay out related buttons, such as the actions above a table, with consistent
spacing. [confirm: to switch between options, use a
[toggle group](?path=/docs/component-library-toggle-group--docs) instead.]

### Sharing the width

Set `fullWidth` so buttons in a row share the container's width equally. Stacked buttons always
stretch.

```html
<bit-button-group fullWidth> ...buttons here... </bit-button-group>
```

### Stacking when space runs out

With `orientation="auto"`, the buttons stay in a row while they fit and all stack once they don't.
Give the group a definite width, such as a block container or `tw-w-full`; inside a shrink-to-fit
parent it has no width to measure against.

```html
<bit-button-group orientation="auto" fullWidth> ...buttons here... </bit-button-group>
```

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001963-54496)
