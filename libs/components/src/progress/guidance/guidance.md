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

## Content

- For uploads, put the file size in the `end` hint. Abbreviate units as MB or GB.
- Pair the bar with text or a percentage that says what the system is doing and what the progress
  stands for.

## Accessibility

The component sets the `progressbar` role and its value attributes. What you're responsible for:

- **Unique accessible name.** Every progress bar needs one. The `label` slot provides it; without a
  label, set `accessibleName`. With neither, the bar falls back to "progress bar \{number\}", which
  says nothing about what it measures.
- **Password strength.** Set `aria-describedby` on the password field to the progress bar's
  `progressBarId`. Screen readers then read the strength after the user finishes typing.

## Why

### Always show a label

A text description lets people who don't know the pattern read what the bar measures. It also lets
assistive technology describe the bar to people who can't see all or part of it.
