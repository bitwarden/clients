## Usage

Dialogs focus the user on a specific action. Use them sparingly: they draw attention to themselves
and interrupt when overused.

### Which dialog to use

- **[Dialog](?path=/docs/component-library-dialogs-dialog--docs)**: content wider than 384px or
  many interactive elements, such as the web app's edit vault item form.
- **[Simple Dialog](?path=/docs/component-library-dialogs-simple-dialog--docs)**: alerts and simple
  confirmations, such as speedbumps.
- **[Drawer](?path=/story/component-library-dialogs-service--drawer)**: non-blocking, supplementary
  content. Requires `bit-layout`.

[confirm: when not to use a dialog. Draft: for feedback that doesn't need to block the user, use a
toast or a callout.]

### Backdrop clicks

Clicking the backdrop closes the dialog. When the user has to complete an action before returning to
the page, such as a confirmation, set `disableClose`. It also stops Esc from closing the dialog.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002269-66756),
[drawer](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002269-66761)
