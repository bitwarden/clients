## Usage

Use `bit-color-password` to display a password or other generated secret so each character type
stands out: letters in the main text color, numbers in primary, and special characters and spaces in
danger. It's used mainly on the Generator pages and in the Login item form. It's display only; for
entering a password, use a `bitInput` with `type="password"` in a `bit-form-field`, with a
`bitPasswordInputToggle` suffix icon button to show and hide it.

### Character count

Set `showCount` to number each character, so users can find a character by its position. The Login
item form uses this.
