## Usage

Use the progress bar lockup when progress needs an illustration, title or description around the
bar. For the bar on its own, use the
[progress bar](?path=/docs/component-library-progress-progress-bar--docs).

### Lockup slots

- `[slot=illustration]`: optional. A `bit-svg` illustration.
- `[slot=title]`: optional.
- `[slot=description]`: optional.
- `bit-progress-bar`: required. The lockup throws an error without one.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001375-701)

## Content

- Write the title verb first: "Loading", "Loading [object]", "Uploading [object]".
- Keep the description as short as possible. Say what's happening, how long it will take, why it's
  happening, or what the user can do in the meantime.
