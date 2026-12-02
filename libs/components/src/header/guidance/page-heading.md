## Page heading

The heading is the required `title` input, prefixed by `icon` and followed by anything in
`slot="title-suffix"`.

### When breadcrumbs take over the heading

When a projected `bit-breadcrumbs` has an **active** breadcrumb (one whose `route` matches the
current URL), that breadcrumb becomes the page's `<h1>`, marked `aria-current="page"`. The header
then skips its own heading so the page never has two `<h1>` elements: `title`, `icon` and
`slot="title-prefix"` don't render. `slot="title-suffix"` still renders, after the active
breadcrumb.

- Always pass a real `title`. It renders whenever no breadcrumb is active: pages with no
  breadcrumbs, breadcrumbs with no `route` (they render as buttons and never match), and lists whose
  routes don't match the current URL.
- Don't use the breadcrumbs' `showTrailingArrow` with an active crumb. The arrow is for a heading
  that sits below the breadcrumbs as a separate element.

### Wrapping the header

The header and breadcrumbs coordinate through `HeaderContext`. A wrapper that projects
`slot="breadcrumbs"` through to `bit-header` must provide `HeaderContext`; without it the
breadcrumbs have nothing to register with.
