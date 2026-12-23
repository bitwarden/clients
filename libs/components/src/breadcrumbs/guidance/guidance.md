## Usage

Use breadcrumbs to show where the user is in a hierarchy of pages, usually data organized in
containers such as collections, folders or projects, and to let them go back to a parent page. Pair
them with the page content.

The active breadcrumb is always the last one (see
[Breadcrumbs with page header](#breadcrumbs-with-page-header) for the exception). Some examples
don't follow this, to show how active styling works with the router.

### Routes

Give a breadcrumb a `route` to render it as a link. Without a `route` it renders as a button and
needs a `(click)` handler. Only routed breadcrumbs show the active page, as static text; button
breadcrumbs aren't connected to the router.

### Start slot

For a richer leading visual than the `icon` input, project an element into the `start` slot,
usually a `bit-icon-tile`. The breadcrumbs `size` sets the icon tile's size.

A crumb can have no leading element, an icon or an icon tile. Use an icon tile when the crumb
benefits from color-coding and icon recognition. Use `icon` when there's no color-coding.

### Sizes

Use the base size on large screens with plenty of horizontal space. Use `sm` where space is tight,
such as small screens and the browser extension.

### Overflow

When the trail doesn't fit, the middle crumbs move into a "More" menu after the root; the root and
current page stay visible. This follows the container width, not a fixed count. As space shrinks
further, the root moves into the menu too, and finally the current page truncates.

Design specifies collapsing every crumb between the root and the current page into the menu once
the user is more than 4 levels deep, even if the trail fits; the component doesn't do this yet.

Declare crumbs in path order, root first. The crumbs closest to the current page collapse first. A
collapsed crumb keeps its route or click handler and label, rendered as a menu item.

### Breadcrumbs with page header

Breadcrumbs projected into a [Header](?path=/docs/component-library-header--docs) through
`slot="breadcrumbs"` decide with it which component renders the page heading. When a breadcrumb
matches the current route, it renders as the page's `<h1>` and the header hides its own title, so
the page still has one `<h1>`. This needs both components to share a `HeaderContext`, which a
wrapper around `bit-header` has to provide. See
[Page heading](?path=/docs/component-library-header--docs#page-heading) for details.

When the header shows the active page outside the breadcrumbs, such as in a separate heading, set
`showTrailingArrow` to add one last arrow pointing to that heading. Place the heading directly below
the breadcrumbs. Don't use `showTrailingArrow` when the last breadcrumb is the active one.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001963-50221)

## Content

- Use the exact name of the page or section as the breadcrumb label.
- Labels truncate rather than wrap when space is tight. The component collapses crumbs into the
  "More" menu before it truncates.

## Accessibility

The component renders a labeled navigation landmark, keeps collapsed crumbs as links or buttons in
the "More" menu, and labels the menu trigger. What you're responsible for:

- **Links for navigation.** Give crumbs that go to another page a `route`, so they're links rather
  than buttons. A crumb without a `route` renders as a button that emits `(click)`.
