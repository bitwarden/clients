## Usage

`bit-header` shows a page's title, an optional icon, and the controls and navigation that belong to
that page. It renders the page's `<h1>`, so use exactly one per page. Clients usually wrap it in
their own header component (`app-header` in web, `app-desktop-header` in desktop) and project
content through that rather than using `bit-header` directly. The browser extension uses its own
`popup-header` instead.

### Responsive layout

With the `VFO1Foundation` flag on, the header lays out by its own width, not the screen's. Page
controls move below the title and subtitle, above the tabs, when the header is narrower than 672px.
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
| `slot="secondary"`    | **Deprecated.** A second row of controls below the default slot        |

### Default slot

Put page-level controls here: search inputs, primary buttons, menus. They sit at the end of the
title row, and the gap between them is applied for you.

### Breadcrumbs

Breadcrumbs render above the title. An active breadcrumb also changes what the heading is; see
[Page heading](#page-heading).

### Title prefix

Leading content in place of the monochrome `icon` input, commonly a `bit-icon-tile`. It only renders
while the `VFO1Foundation` feature flag is on, and drops when a breadcrumb is promoted.

### Title suffix

The suffix follows whichever heading is visible: the header's own `<h1>`, or a promoted breadcrumb.
It sits beside the heading, not inside it, so it isn't part of the heading's accessible name.

### Secondary slot (deprecated)

Don't use `slot="secondary"`; put page controls in the default slot. Secondary content renders while
the `VFO1Foundation` flag is off and is dropped once it's on, so migrate remaining usages.

To migrate, remove the `slot="secondary"` attribute:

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

While both layouts are supported, branch on the flag. Angular matches `slot` at compile time and
only looks one level into control flow, so keep the branches flat; nesting them inside another
`@if` sends the content to the default slot in both cases:

```html
@if (canEdit() && vfo1Enabled()) {
<button bitButton buttonType="secondary" (click)="edit()">Edit</button>
} @else if (canEdit()) {
<button bitButton slot="secondary" buttonType="secondary" (click)="edit()">Edit</button>
}
```

Remove the `@else if` branch along with the flag. See
[Feature Flags](?path=/docs/documentation-feature-flags--docs) for previewing stories in either
state.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002014-26114)
