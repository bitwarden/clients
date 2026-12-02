## Accessibility

The component renders each chip as a button named by its label inside a `role="group"`, labels the
`+N` chip "Show N more", gives every chip a tooltip with its full label, and moves focus to the
`+N` chip (or the last visible chip) when resizing hides the focused one. What you're responsible
for:

- **Naming the group.** Pass `accessibleName` (for example "Shared folders") when nothing nearby
  says what the collection is. Chip labels say what each chip is, not what the set is. Omit it when
  a column header or heading already does that job.
- **Naming dismissible chips.** In a dismissible group, each dismiss button is named "Remove" plus
  the item's label. Give an item an `accessibleName` when its visible label leans on context, such
  as an icon, to identify it. It also fills the tooltip.
