## Accessibility

The dismiss button is the chip's only focusable control, and the component names it "Remove" plus
the label. What you're responsible for:

- **Terse labels.** Set `accessibleName` when the visible label doesn't identify the value on its
  own, such as when surrounding context supplies the rest. It replaces the label in the dismiss
  button's name.
