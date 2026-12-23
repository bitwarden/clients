## Usage

Use a spinner lockup when a loading state needs a visible title or description next to the spinner.
For a spinner on its own, use [spinner](?path=/docs/component-library-spinner--docs). For progress
you can measure, use the
[progress bar lockup](?path=/docs/component-library-progress-progress-bar-lockup--docs).

Use it for waits that may be long, or where what's happening may be unclear to the user. Explaining
it sets expectations and makes the wait feel shorter.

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

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001375-412)

## Content

- When the description is a full sentence, end it with a period.

[confirm: no other rules are documented yet. Draft, matching the progress bar lockup:]

- Write the title verb first: "Loading", "Loading items", "Importing data".
- Keep the description short: what's happening, how long it may take, or what the user can do in
  the meantime.
- Use sentence case.

## Accessibility

The component includes a spinner that screen readers read as "Loading", followed by the title and
description. What you're responsible for:

- **Avoid repeating "Loading".** The lockup's spinner always reads "Loading", so a title of
  "Loading" is read twice. [confirm: should titles avoid "Loading", or should the lockup hide the
  spinner's text?]
- **Announce changes.** The lockup isn't a live region. [confirm: announce loading and completion
  with a `role="status"` region or `LiveAnnouncer` when it appears after a user action.]
