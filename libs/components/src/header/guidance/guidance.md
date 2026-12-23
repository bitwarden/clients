## Usage

`bit-header` shows a page's title, an optional icon, and the controls and navigation that belong to
that page. It renders the page's `<h1>`, so use exactly one per page. Clients usually wrap it in
their own header component (`app-header` in web, `app-desktop-header` in desktop) and project
content through that rather than using `bit-header` directly. The browser extension uses its own
`popup-header` instead.

### Responsive layout

The header lays out by its own width, not the screen's. Page controls move below the title and subtitle, above the tabs, when the header is narrower than 672px.
Design specifies this by screen width: less padding from 640px to 768px, and controls stacked at
640px and below. The component doesn't do this yet.

### Content slots

| Slot                  | Description                                                            |
| --------------------- | ---------------------------------------------------------------------- |
| default               | controls that act on the page, aligned to the end of the title row     |
| `slot="breadcrumbs"`  | a `bit-breadcrumbs` showing where the page sits in the hierarchy       |
| `slot="title-prefix"` | leading content shown before the title                                 |
| `slot="title-suffix"` | content appended inline to the title, typically an icon or icon button |
| `slot="subtitle"`     | additional page information to complement the page title               |
| `slot="tabs"`         | a `bit-tab-nav-bar` for navigation within the page                     |

### Default slot

Put page-level controls here: search inputs, primary buttons, menus. They sit at the end of the
title row, and the gap between them is applied for you.

### Breadcrumbs

Breadcrumbs render above the title. An active breadcrumb also changes what the heading is; see
[Page heading](#page-heading).

### Title prefix

Leading content in place of the monochrome `icon` input, commonly a `bit-icon-tile`. It drops when a
breadcrumb is promoted.

### Title suffix

The suffix follows whichever heading is visible: the header's own `<h1>`, or a promoted breadcrumb.
It sits beside the heading, not inside it, so it isn't part of the heading's accessible name.

### Migrating from `slot="secondary"`

The header no longer has a second row of controls, and content projected into `slot="secondary"` is
not rendered. Remove the attribute so the content falls into the default slot:

```html
<!-- Before -->
<bit-header title="Project">
  <button bitButton slot="secondary" buttonType="secondary">Edit</button>
</bit-header>

<!-- After -->
<bit-header title="Project">
  <button bitButton buttonType="secondary">Edit</button>
</bit-header>
```

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002014-26114)

## Content

- Write the `title` as a short noun that matches the destination, such as "Vault" or "Send".
- Add a subtitle only when the title alone doesn't give enough context.
- Treat a leading icon as decoration. Don't rely on it as the only way to identify the page.

## Accessibility

The header renders the page's `<h1>` and hands it to an active breadcrumb when there is one. What
you're responsible for:

- **One header per page.** A second header means a second `<h1>`.
- **Labels on suffix icon buttons.** The title suffix isn't part of the heading's accessible name, so
  an icon button there needs its own `label`.
