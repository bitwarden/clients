## Usage

Use `bit-file-upload` to upload a single file: a "Choose File" button and the selected filename.
To upload multiple files, use
[`bit-file-dropzone`](/?path=/docs/component-library-form-file-dropzone--docs) instead.

```html
<bit-file-upload accept=".json" formControlName="file">
  <bit-label>License file</bit-label>
  <bit-hint>JSON only</bit-hint>
</bit-file-upload>
```

### It is the form field

The component wraps `bit-form-field` itself. Don't put it inside another `bit-form-field`; project
`<bit-label>` and `<bit-hint>` straight into it.

### Value

The value is a single `File`, or `null` when nothing is selected.

```ts
form = new FormGroup({
  file: new FormControl<File | null>(null),
});
```

### Required and errors

The required marker shows when the control has `Validators.required`. The error border and message
show when the control is invalid and touched; drive them with validators on the control.

### Uploading

Files upload when the form is submitted, not when they're picked. Don't show an uploading state
unless the upload happens on selection.

### Long filenames

Long filenames truncate in the middle, so the start and the extension stay visible. The full name
shows on hover.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001723-4516)

## Content

- Write labels in 1–3 words, in sentence case, with no ending punctuation.
- Use a hint only when the upload has non-obvious effects or formatting requirements, such as
  accepted types and limits ("JSON only"), so users know before they pick.
- [confirm: draft] The label names what to upload ("License file", "Attachments"), not the action
  ("Choose a file").

## Accessibility

Both components announce selection changes and label their own delete buttons. What you're
responsible for:

- **A meaningful `<bit-label>`.** It's the picker's accessible name, and the component throws
  without one.
