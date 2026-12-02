## Accessibility

The component sets `aria-expanded`, `aria-controls` and the region's label, and handles
<kbd>Enter</kbd>, <kbd>Space</kbd> and focus styling. What you're responsible for:

- **Title as accessible name.** The title is the trigger's name and the panel's label, so it must
  make sense on its own.
- **End slot.** Content in `slot="end"` renders inside the trigger button. Don't put buttons, links
  or other interactive elements there. [confirm: not documented before; follows from the template.]
- **Headings.** The title isn't a heading element. [confirm: if the page outline needs the section
  titles as headings, how should consumers handle it?]
