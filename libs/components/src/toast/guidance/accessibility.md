## Accessibility

The container announces toasts through a polite live region, and `error` toasts use `role="alert"`
so they're announced right away. What you're responsible for:

- **Don't rely on the toast alone.** It disappears on its own, so don't put information or actions
  in it that the user can't find elsewhere. [confirm]
