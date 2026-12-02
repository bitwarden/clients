## Usage

Use a progress bar when the system is working on something and you can predict how long it will
take, such as uploads, downloads, data processing or report generation. It shows how much is done
and how much is left. Use it on its own, as in full-page loading or multi-step processes, or inside a
card, panel or dialog when the progress belongs to a specific task.

Don't use it for:

- Loading you can't predict the length of. Use a
  [spinner](?path=/docs/component-library-spinner--docs) instead.
- Very short actions, where progress feedback adds friction.
- More than one progress indicator competing in the same view.

To add an illustration, title and description, use the
[progress bar lockup](?path=/docs/component-library-progress-progress-bar-lockup--docs).

### Label

Always show a label, passed in the `label` slot, that says what the bar measures.

### Hints

Pass helper hints in the `start` and `end` slots. With nothing in `start`, it shows
"[value]% complete". Set `hideStartHint` to show no start hint at all.

When the bar measures something other than progress, such as password strength, pass a `bit-hint`
in `start` that fits the context.

### Strength indicators

For password strength, use these variants:

- **Weak:** `danger`
- **Weak2:** `warning`
- **Good:** `primary`
- **Strong:** `success`

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001375-701)
