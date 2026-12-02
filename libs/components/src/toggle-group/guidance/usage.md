## Usage

Use a toggle group as a quick filter over a data set, where exactly one option is active. For
example, the Admin Console Members page filters members by status: all, invited, needs
confirmation, revoked. [confirm: for a choice inside a form, use radio buttons; for filters in a
`bit-table-v2` toolbar, use its filter chips.]

Add a badge to a toggle to show how many items match that option.

### Width

- **Default:** the group fills its container on small screens and sizes to its content from the `md`
  breakpoint up.
- **`fullWidth`:** the group fills its container, with equal-width toggles.
- **`inline`:** the group always sizes to its content and never expands. Use it inside cards and other
  constrained layouts.

When the container is too narrow to fit the toggles, the group turns into a dropdown, and returns
when there's room again. `[(selected)]` works the same in every mode, so you don't need to handle
the dropdown separately.
