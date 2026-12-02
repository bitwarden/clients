## Usage

Use a spinner lockup when a loading state needs a visible title or description next to the spinner.
For a spinner on its own, use [spinner](?path=/docs/component-library-spinner--docs). For progress
you can measure, use the
[progress bar lockup](?path=/docs/component-library-progress-progress-bar-lockup--docs). [confirm]

### Layout

- `horizontal` (default): spinner and text side by side.
- `vertical`: spinner above centered text.

[confirm: when to pick each. Likely: horizontal inline or in narrow rows, vertical when the lockup
fills an empty area.]

### Sizes and variants

It takes the same sizes and variants as the spinner; see the spinner's guidance for when to use
each. The text scales with the size.

### Slots

- `[slot=title]`: bold heading.
- `[slot=description]`: body text.

Both accept HTML for emphasis and formatting.

```html
<bit-spinner-lockup>
  <span slot="title">Loading</span>
  <span slot="description">This may take a minute.</span>
</bit-spinner-lockup>
```
