## Why

### Move focus after navigation

In a single-page app, a route change doesn't reload the page, so focus stays on the link the user
activated, and screen reader users get no sign that the page changed. Moving focus to `main` mimics a
full page load.

### No fallback to `main` when the target is missing

If a custom target isn't found, the right next element is unknown, and `main` isn't assumed to be it.
Raise it if missing targets turn out to be common, such as a target rendered after the navigation
ends.
