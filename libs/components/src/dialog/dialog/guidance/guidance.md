## Usage

Use `bit-dialog` when content is wider than 384px or has many interactive elements, such as the web
app's edit vault item form. For alerts and simple confirmations, use the
[Simple Dialog](?path=/docs/component-library-dialogs-simple-dialog--docs). To compare dialog
types, see the [Dialogs overview](?path=/docs/component-library-dialogs--docs).

### Size

- **`large`** (48rem): many interactive elements or tabbed content.
- **`default`** (36rem): most dialogs, with some content and a few interactive elements, such as
  master password confirmation.
- **`small`** (24rem): [confirm: no guidance yet. When should it be used instead of a Simple
  Dialog?]

### Loading state

Set `loading` when the dialog takes more than a few seconds to load, as you would for a page.

### Tabs

Use tabs to separate related content within a dialog. Put the `bit-tab-group` in the dialog content;
its tabs stay pinned below the header while the content scrolls. Avoid combining tabs with an icon
tile.

### Alternate background

Set `background="alt"` for dialogs that contain several card sections.

### Forms

Put `bit-dialog` on the `<form>` element instead of wrapping the dialog in a form.

```html
<form bit-dialog [formGroup]="formGroup" [bitSubmit]="submit">...</form>
```

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002269-66756)

## Content

- Keep titles and subtitles short. Each is cut off after two lines, with no tooltip, so the rest
  can't be read.
- [confirm: draft] Use sentence case for the title and name the task, such as "Edit item".
- Follow the [button content rules](?path=/docs/component-library-button--docs) for footer actions.

## Accessibility

What you're responsible for:

- **A heading with an image header.** An image header has no title, so the heading you mark with
  `bitDialogTitleContainer` is what names the dialog for screen readers. Don't leave it out.
- **Empty `alt` on decorative images.** Give a header image `alt=""` unless it carries information
  the text doesn't.

## Why

### The form hosts the dialog

Putting `bit-dialog` on the `<form>` keeps the dialog's styling intact. The dialog puts its width,
90vh max height and flex column layout on its host element, which the scrolling body and footer
size against. A wrapping `<form>` would be an extra, unstyled element between the overlay and that
host. Raise it if a layout needs a form around only part of the dialog.
