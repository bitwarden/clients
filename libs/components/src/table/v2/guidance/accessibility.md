## Accessibility

Sort buttons set `aria-sort` and `aria-pressed`, rows show a focus ring when anything inside is
focused, and the selection checkboxes are labelled. What you're responsible for:

- **Column headers.** Give every column a header. A column with no visible header, such as actions,
  still needs screen reader text.
- **Repeated row actions.** Label each one with its row: "Edit Netflix", not "Edit". This includes
  `bitHoverReveal` actions, which stay focusable while hidden.
- **Cell structure.** Don't span data across cells.
- **Checkbox labels.** If a row needs more context than the default checkbox label, override it in
  the cell template.
- **List presentation.** Put `data-fvw-target` on the focusable element in the cell and remove its
  own `focus-visible:` ring.
