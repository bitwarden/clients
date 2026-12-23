## Usage

Use `bitButton` for actions with a text label. Don't hide the label; for an icon with no visible
label, use `bitIconButton`. For navigation inside a sentence, use `bitLink`.

### `<a>` or `<button>`

- Navigating to another page: `<a bitLink>`, or `<a bitButton>` with a Ghost type. Don't use a
  primary or secondary button for purely navigational links.
- Acting on the current page, or opening a dialog: `<button bitButton>`

### Button types

Pick the type by the action's importance, not its look. Each type except `secondary` comes in solid
(default), `Outline` and `Ghost` variants.

- **`primary`** (filled): the main action on a page or in a dialog. Use only one per view, for the
  user's ideal action.
- **`secondary`** (neutral): less prominent actions. Several can sit beside one primary action.
- **Ghost** (`primaryGhost` and the other `*Ghost` types): optional or less important actions,
  tertiary in the hierarchy. Can also stand in for a link.
- **`subtle`**: tertiary actions, less prominent than secondary.

Prefer `secondary` and the `primary` types over the status colors. Use a status color only to
signal a system status:

- **`danger`**: only for destructive actions that remove or permanently change data and can't be
  undone, such as Delete.
- **`warning`**: actions that need caution or attention.
- **`success`**: positive or completing actions.

Other types in `ButtonTypes`:

- **`side-nav`**: icon buttons on the side nav background. Used by the navigation components and
  side nav filters in web and desktop.
- **`unstyled`**: adds no color styles.
- **`contrast`** (with `Outline` and `Ghost`): only used by the desktop account switcher, on a brand
  background.
- **`accentPrimary`** (with `Outline` and `Ghost`): not used outside the component library yet.

`contrast` and `unstyled` are also available. Use the default (`secondary`) unless the scenario or
design guidance calls for another type.

### Outline

Use the `Outline` types only when the button or group sits on a colored background, such as a
callout or banner. An outline button ranks with `secondary`, below a primary button.

### Groups

Lay out a group with `bit-button-group`, which sets the spacing (`tw-gap-3`). In page content,
dialog footers and forms, put the primary action first (on the start side). In headers and
navigation areas, put it last.

### Icons

Use `startIcon` or `endIcon` with a `bwi-*` name. Don't put a `<bit-icon>` inside the button; its
spacing and color won't match.

- **Start icon:** a helpful icon, such as a plus for an Add or Create action. Leave it out if it
  doesn't add recognition or meaning.
- **End icon:** a contextual indicator, such as an external link or pop-out icon when the action
  opens a new window or tab.

```html
<button bitButton startIcon="bwi-plus">Add item</button>
<button bitButton endIcon="bwi-angle-right">Next</button>
```

### Block

Buttons size to their label by default. Use `block` when the button needs a fixed width; the label
wraps to two lines if it doesn't fit. Labels wrap rather than truncate.

### Berry

Place a `<bit-berry>` inside the button to pin it to the top-end corner. It's hidden while the
button is disabled or loading.

```html
<button bitButton>
  Import items
  <bit-berry type="status" variant="premium"></bit-berry>
</button>
```

### Long-running actions

For submit buttons and actions that call the server, use the
[async actions directives](?path=/docs/component-library-async-actions-overview--docs) instead of
managing `loading` yourself.

### Floating action button

In the browser extension, use a floating action button for core actions such as Add. Use the vault
library's `vaultFab` button and put it in the popup page's `floating-action` slot, which floats it
over the content in the lower-right corner and adds 80px of padding below the content so nothing is
hidden behind it. Design specifies 24px from the right and bottom edges; the slot uses 16px.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001963-54496)
