## Usage

Use `bit-color-password` to display a password or other generated secret so each character type
stands out: letters in the main text color, numbers in primary, and special characters and spaces in
danger. It's used mainly on the Generator pages and in the Login item form. It's display only; for
entering a password, use a `bitInput` with `type="password"` in a `bit-form-field`, with a
`bitPasswordInputToggle` suffix icon button to show and hide it.

### Character count

Set `showCount` to number each character, so users can find a character by its position. The Login
item form uses this.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002242-37074).
Design plans to update this component; the update isn't designed or built yet.

## Accessibility

The component has screen readers announce each character separately, including spaces, and copies
plain text. What you're responsible for:

- **Contrast off the default backgrounds.** The character colors meet WCAG contrast on `background`
  and `background-alt`. On any other background, check contrast in both light and dark themes.
