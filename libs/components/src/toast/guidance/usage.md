## Usage

Use a toast for brief feedback about an action the user just took, such as a save that succeeded or
failed. [confirm: for messages that must stay on screen or need the user to act, use a callout or a
dialog instead.]

### Showing a toast

Call `ToastService` from Angular code:

```ts
this.toastService.showToast({
  variant: "success",
  message: this.i18nService.t("itemSaved"),
});
```

Pass an array as `message` to show several paragraphs. The toast closes on its own after about 5
seconds, longer for long messages.

### Variants

Pick the variant by meaning: `success`, `error`, `warning` or `info`.

### Toast container

Each client app needs one `<bit-toast-container>` at its root. Toasts render there and are announced
from it. The web, browser and desktop apps already have one.

A redesigned toast is designed, not built yet.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002257-55534)
