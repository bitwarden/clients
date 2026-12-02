## Accessibility

The component renders a labeled navigation landmark, keeps collapsed crumbs as links or buttons in
the "More" menu, and labels the menu trigger. What you're responsible for:

- **Links for navigation.** Give crumbs that go to another page a `route`, so they're links rather
  than buttons. A crumb without a `route` renders as a button that emits `(click)`.
