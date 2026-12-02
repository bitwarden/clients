---
paths:
  - "**/*.html"
  - "**/*.component.ts"
  - "**/*.directive.ts"
---

# Component catalog

Before using a component from `@bitwarden/components`, read its `guidance/` folder (under
`libs/components/src/`). `usage.md` says when to use it and what to use instead; `accessibility.md`
says what you have to do; `why.md` gives the reasons behind rules. Read topic files (such as
`table/v2/guidance/filters.md`) when your task touches that topic.

## Rules

- Build from these components. If none fits, stop and describe the gap; don't build a substitute.
- When a rule's reason in `why.md` doesn't hold for your task, follow the rule and flag the mismatch
  in your summary. Don't deviate silently.
- Don't reach into a component's internals through the DOM (`querySelector`, `data-*` selectors,
  `::ng-deep`, polling). If you need something it doesn't expose, add it to the component in a
  separate pull request.
- `[confirm: …]` in a guidance file marks a draft nobody has checked yet. Treat it as a likely
  answer, and say in your summary if you relied on it.

## Actions

- `button`: actions with a text label.
- `icon-button`: an action shown as an icon only.
- `link`: navigation inside text, and low-emphasis actions.
- `button-group`: lays out related buttons with consistent spacing.
- `menu`: a list of actions or options opened from a trigger.
- `async-actions`: `bitAction` / `bitSubmit` for buttons that start a server call.
- `bulk-actions-bar`: actions on a set of selected items.

## Forms

- `form`: Reactive Forms structure, validation and layout.
- `form-field`: label, hint and errors around an input or select.
- `input`: `bitInput` on native inputs; `autofocus`.
- `select`: pick one value from a list in a form.
- `checkbox`: an option saved with a form.
- `switch`: an on/off setting that takes effect immediately.
- `toggle-group`: a quick filter where exactly one option is active.
- `search`: filter or search a page, list or table.
- `file-upload`: pick one file inline (`bit-file-upload`) or drag and drop (`bit-file-dropzone`).
- `color-password`: display a password or generated secret.

## Data and lists

- `table/v2`: any new table of records. `table` (v1) is deprecated.
- `item`: a horizontal card with actions; an alternative to a table.
- `filter-menu`: filter chips that narrow a list or table.
- `chips`: which chip to use. `chips/chip` for removable values, `chips/chip-action` for a one-off
  action, `chips/chip-group` for a row of tags. `chips/chip-filter` is deprecated.

## Feedback and status

- `banner`: global messages across pages.
- `callout`: messages tied to part of a page.
- `toast`: brief feedback about an action the user just took.
- `status-lockup`: empty, error, permission and completion states that fill a content area.
- `spinner`: loading with no predictable duration. `spinner-lockup` adds a title.
- `skeleton`: loading when the content's shape is known.
- `progress`: progress bar for work with a predictable duration; lockup adds a title.
- `badge`: a short, non-interactive status label.
- `berry`: a small status or notification indicator on another element.

## Overlays

- `dialog`: overview, plus `dialog/dialog` for forms and wide content, `dialog/simple-dialog` for
  alerts and confirmations, and drawers.
- `popover`: anchored overlays, help text, coachmarks and spotlights. Read
  `popover/guidance/anchoring.md` before pointing one at an element.
- `tooltip`: a short hint on hover and focus.
- `disclosure`: show and hide an area with a button.
- `accordion`: sections of related content, shown one at a time.

## Layout and navigation

- `header`: a page's title, icon and page-level controls; renders the `<h1>`.
- `anon-layout`: unauthenticated pages.
- `navigation`: side nav sections.
- `breadcrumbs`: where the user is in a hierarchy.
- `tabs`: content in the same context that doesn't need to be seen at once.
- `stepper`: a long task split into ordered steps.
- `section`: groups related content on a page.
- `container`: caps content width.
- `card/base-card`: the standard card surface; usually use `bit-card`.
- `hover-reveal`: secondary actions shown on hover or focus.
- `a11y`: router focus management.

## Content

- `typography`: `bitTypography` text styles.
- `icon`: `bwi-*` font icons. `svg`: multi-color illustrations. `icon-tile`: an icon in a colored
  square.
- `avatar`: a user profile.
- `kbd`: a keyboard shortcut hint.
