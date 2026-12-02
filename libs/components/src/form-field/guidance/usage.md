## Usage

Wrap a `bitInput` control (`<input>`, `<select>`, `<textarea>`) or `bit-select` in `bit-form-field`
to give it a `<bit-label>`, an optional `<bit-hint>`, and error display. For layout, spacing and
validation rules across a whole form, see [Forms](?path=/docs/component-library-form--docs).

[confirm: draft from the code]

- Don't wrap `bit-file-upload` or `bit-file-dropzone`; they include their own form field.
- Use `bitPrefix` and `bitSuffix` for icon buttons and text attached to the control, as in the Input
  group examples. Use `bitPasswordInputToggle` on a suffix icon button for password fields.
