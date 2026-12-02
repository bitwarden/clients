## Usage

Use a spinner when something is loading and you can't predict how long it will take. Use something
else when:

- You can predict the duration: [progress bar](?path=/docs/component-library-progress-progress-bar--docs).
- You know the shape of the loading content: [skeleton](?path=/docs/component-library-skeleton--docs).
- The wait may be long, or what's happening may be unclear to the user: pair the spinner with text
  that explains it, using a
  [spinner lockup](?path=/docs/component-library-spinner-lockup--docs).
- A button is loading: the button's own `loading` state.

Don't use a spinner for very short actions, where feedback isn't needed, or for more than one
loading state in the same view.

### Sizes

- **`sm`** (16px): list items and compact cards.
- **`md`** (24px): where `base` is too large.
- **`base`** (56px): most cases.
- **`lg`** (80px): hero sections and feature highlights.

### Variants

Use the default (`primary`) unless the scenario or design guidance calls for another variant, such
as `contrast` on a dark background.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001375-412)
