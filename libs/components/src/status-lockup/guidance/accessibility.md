## Accessibility

The title always renders as an `<h3>`. What you're responsible for:

- **Heading order.** Check that an `<h3>` fits the page's heading hierarchy. If it doesn't, adjust
  the surrounding page structure, not the component.
- **Graphic.** If the graphic is decorative, set `aria-hidden="true"` on it. If it carries meaning,
  give it an accessible label.
