## Usage

Use `bit-simple-dialog` for alerts and simple confirmations, such as speedbumps. For forms or
content wider than 384px, use the [Dialog component](?path=/docs/component-library-dialogs-dialog--docs).
Content can scroll, but for larger amounts of content use the Dialog.

### Opening from the service

For a standard confirmation, call `dialogService.openSimpleDialog`. It resolves to `true` if the
user accepted.

```ts
const confirmed = await this.dialogService.openSimpleDialog({
  title: this.i18nService.t("deleteItem"),
  content: this.i18nService.t("deleteItemConfirmation"),
  type: "danger",
});
```

### Types

`type` sets the icon and its color. With `danger`, the accept button is also a danger button.

| type      | icon                       |
| --------- | -------------------------- |
| `primary` | `bwi-business`             |
| `success` | `bwi-star`                 |
| `info`    | `bwi-info-circle`          |
| `warning` | `bwi-exclamation-triangle` |
| `danger`  | `bwi-error`                |

[confirm: when to pick each type isn't documented.]

`speedbump` and `loading` types are designed, not built yet.

### Forms in simple dialogs

Put `bit-simple-dialog` on the `<form>` element instead of wrapping the dialog in a form.

```html
<form bit-simple-dialog>...</form>
```

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002269-66756)

## Content

- Buttons default to "Yes" and "No". If you set `acceptButtonText`, the cancel button becomes
  "Cancel". Set `cancelButtonText` to `null` to remove it.
- [confirm: draft] Ask the title as a question about the action, such as "Delete item?".
- [confirm: draft] Use the content to explain the consequence, not to repeat the title.
- [confirm: draft] Name the action on the accept button, such as "Delete", instead of "Yes".
