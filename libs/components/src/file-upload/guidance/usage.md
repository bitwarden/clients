## Usage

Use `bit-file-upload` to pick one file inline in a form: a "Choose File" button and the selected
filename. For a drag-and-drop area, or to pick several files, use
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

### Long filenames

Long filenames truncate in the middle, so the start and the extension stay visible.
