## Usage

Use `bit-file-dropzone` with `multiple` to upload multiple files. Users can click the area to open
the file picker or drop files onto it. Selected files are listed below the dropzone with their size
and a delete button. For a single file, use
[`bit-file-upload`](/?path=/docs/component-library-form-file-upload--docs) instead.

```html
<bit-file-dropzone [maxFileSize]="30" multiple formControlName="files">
  <bit-label>Upload files</bit-label>
  <bit-hint>SVG, PNG, JPG or GIF (MAX. 800x400px)</bit-hint>
</bit-file-dropzone>
```

### It is the form field

The component wraps `bit-form-field` itself. Don't put it inside another `bit-form-field`; project
`<bit-label>` and `<bit-hint>` straight into it.

### Value

The value is always `File[]`; an empty array means no files. To pre-populate the list, call
`setValue([...])` on the control before the component renders.

```ts
form = new FormGroup({
  files: new FormControl<File[]>([], { nonNullable: true }),
});
```

### Required and errors

The required marker shows when the control has `Validators.required`. The error border and message
show when the control is invalid and touched; drive them with validators or `setErrors` on the
control.

### Long filenames

Long filenames truncate in the middle, so the start and the extension stay visible. The full name
shows on hover.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001723-4516)
