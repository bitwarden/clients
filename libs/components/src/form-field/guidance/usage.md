## Usage

Wrap a `bitInput` control (`<input>`, `<select>`, `<textarea>`) or `bit-select` in `bit-form-field`
to give it a `<bit-label>`, an optional `<bit-hint>`, and error display. For layout, spacing and
validation rules across a whole form, see [Forms](?path=/docs/component-library-form--docs).

- Don't wrap `bit-file-upload` or `bit-file-dropzone`; they include their own form field.
- Use `bitPrefix` and `bitSuffix` for icon buttons and text attached to the control, as in the Input
  group examples. Use `bitPasswordInputToggle` on a suffix icon button for password fields.
- Suffix icon buttons are for actions on the content the user entered, such as copying it.
- The label sits above the control and can carry the required marker and a help link in its `end`
  slot; the layout is handled by the component.
- A password strength indicator that replaces the hint is designed, not built yet.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001999-1438)
