---
paths:
  - "**/*.html"
  - "**/*.component.ts"
  - "**/*.directive.ts"
---

# Component Library

How to use `@bitwarden/components` in apps and feature libraries. Rules for building components inside the library live in [libs/components/CODE_STYLE.md](../../libs/components/CODE_STYLE.md).

Before using a component, read its `guidance/` folder (under `libs/components/src/`). `usage.md` says when to use it and what to use instead; `accessibility.md` says what you have to do; `why.md` gives the reasons behind rules. Read topic files (such as `table/v2/guidance/filters.md`) when your task touches that topic.

The catalog below isn't exhaustive. Everything exported is in `libs/components/src/index.ts`; check there before concluding nothing fits. Entries marked "no guidance yet" have no `guidance/` folder: use the component, and read its code comments and stories for how.

## Rules

- Build from these components. If none fits, stop and describe the gap; don't build a substitute.
- Use each component's default variant, type and size unless the scenario or design guidance calls for another. An option that nothing uses yet is still available. Don't pick one without a reason.
- Don't use components marked `@deprecated`; use the replacement the tag names. If it names none, ask before using it.
- Implement each component's documented states and accessibility requirements.
- When a rule's reason in `why.md` doesn't hold for your task, follow the rule and flag the mismatch in your summary. Don't deviate silently.
- Don't reach into a component's internals through the DOM (`querySelector`, `data-*` selectors, `::ng-deep`, polling). If you need something it doesn't expose, add it to the component in a separate pull request.
- `[confirm: …]` in a guidance file marks a draft nobody has checked yet. Treat it as a likely answer, and say in your summary if you relied on it.
- Use `bitTypography` for text that matches a typography style, not Tailwind font-size or weight classes on a plain element.
- On `bit-icon`, use the `fixedWidth` input, not `bwi-fw`. Size icons with Tailwind classes, not `bwi-sm`.
- Use Tailwind classes, not `[style]` bindings or inline `style`, for anything Tailwind covers.
- Before writing your own ARIA or focus handling, check `libs/components/src/a11y/` (`appA11yTitle`, `bitAutofocusFallback`, the router focus manager) and the CDK (`cdkTrapFocus`, `LiveAnnouncer`).
- Don't announce a change the user just made with a native control; the control already announces it.

## Catalog

### Actions

- `button`: actions with a text label.
- `icon-button`: an action shown as an icon only.
- `link`: navigation, anchors and external resources. Actions that change the UI use a button.
- `button-group`: lays out related buttons with consistent spacing.
- `menu`: a list of actions or options opened from a trigger.
- `async-actions`: `bitAction` / `bitSubmit` for buttons that start a server call.
- `bulk-actions-bar`: actions on a set of selected items.

### Forms

- `form`: Reactive Forms structure, validation and layout.
- `form-field`: label, hint and errors around an input or select.
- `input`: `bitInput` on native inputs; `autofocus`.
- `select`: pick one value from a list in a form.
- `checkbox`: an option saved with a form.
- `form-control`: `bit-form-control` or `bit-form-control-card` around a checkbox or
  `input[type=radio][bitRadio]`; `bit-radio-group` for radio buttons. Field vs card and radio
  rules are in `form/guidance/usage.md`. `radio-button` (`bit-radio-button`) is deprecated.
- `control-card`: a card in a list of form control cards whose trailing content is an action, not
  a control. See `form-control/guidance/control-card-usage.md`.
- `multi-select`: pick several values from a list in a form. See `select/guidance/usage.md`.
- `switch`: an on/off setting that takes effect immediately.
- `toggle-group`: a quick filter where exactly one option is active.
- `search`: filter or search a page, list or table.
- `file-upload`: pick one file inline (`bit-file-upload`) or drag and drop (`bit-file-dropzone`).
- `color-password`: display a password or generated secret.

### Data and lists

- `table/v2`: any new table of records. `table` (v1) is deprecated.
- `item`: a horizontal card with actions; an alternative to a table.
- `filter-menu`: filter chips that narrow a list or table.
- `chips`: which chip to use. `chips/chip` for removable values, `chips/chip-action` for a one-off
  action, `chips/chip-group` for a row of tags. `chips/chip-filter` is deprecated.

### Feedback and status

- `banner`: global messages across pages.
- `callout`: messages tied to part of a page.
- `toast`: brief feedback about an action the user just took.
- `status-lockup`: empty, error, permission and completion states that fill a content area.
- `spinner`: loading with no predictable duration. `spinner-lockup` adds a title.
- `skeleton`: loading when the content's shape is known.
- `progress`: progress bar for work with a predictable duration; lockup adds a title.
- `badge`: a short, non-interactive status label.
- `badge-group`: a non-wrapping row of badges with a "+N" overflow. No guidance yet. `badge-list` is
  deprecated.
- `berry`: a small status or notification indicator on another element.

### Overlays

- `dialog`: overview, plus `dialog/dialog` for forms and wide content, `dialog/simple-dialog` for
  alerts and confirmations, and drawers.
- `popover`: anchored overlays, help text, coachmarks and spotlights. Read
  `popover/guidance/anchoring.md` before pointing one at an element.
- `tooltip`: a short hint on hover and focus.
- `disclosure`: show and hide an area with a button.
- `accordion`: sections of related content, shown one at a time.

### Layout and navigation

- `header`: a page's title, icon and page-level controls; renders the `<h1>`.
- `layout`: the app shell (`bit-layout`) and main content area (`bit-page`). No guidance yet.
- `anon-layout`: unauthenticated pages. Design marks it to be deprecated; no replacement exists yet.
- `landing-layout`: full-screen landing pages with header, hero, card and footer. No guidance yet.
- `bottom-navigation`: tab bar for the browser extension popup.
- `overflow-list`: a non-wrapping row that hides items that don't fit, for a "More" menu. No
  guidance yet.
- `navigation`: side nav sections; `side-nav.md` covers the side nav itself.
- `breadcrumbs`: where the user is in a hierarchy.
- `tabs`: content in the same context that doesn't need to be seen at once.
- `stepper`: a long task split into ordered steps.
- `section`: groups related content on a page.
- `container`: caps content width.
- `card`: groups related content and actions (`bit-card`, `bit-card-segmented`).
- `card/base-card`: the card surface without padding, for content that sets its own.
- `hover-reveal`: secondary actions shown on hover or focus.
- `a11y`: router focus management.

### Content

- `typography`: `bitTypography` text styles.
- `icon`: `bwi-*` font icons. `svg`: multi-color illustrations. `icon-tile`: a decorative icon in a
  colored square.
- `avatar`: a user profile.
- `kbd`: a keyboard shortcut hint.
- `copy-click`: `appCopyClick` copies a value to the clipboard on click. No guidance yet.
