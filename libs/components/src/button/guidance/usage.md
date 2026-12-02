## Usage

Use `bitButton` for actions with a text label. For an icon with no visible label, use
`bitIconButton`. For navigation inside a sentence, use `bitLink`.

### `<a>` or `<button>`

- Navigating to another page: `<a bitButton>`
- Acting on the current page, or opening a dialog: `<button bitButton>`

### Button types

Pick the type by the action's importance, not its look. Each type except `secondary` comes in solid
(default), `Outline` and `Ghost` variants.

- **`primary`**: the main call to action, the one tied to the page's purpose. Never put two primary
  buttons next to each other.
- **`secondary`**: actions related only indirectly to the page's purpose. Several can sit together,
  but keep a page to one or two calls to action.
- **`subtle`**: tertiary actions, less prominent than secondary.
- **`danger`**: permanent, destructive actions, and only in settings.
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

### Groups

Lay out a group with `bit-button-group`, which sets the spacing (`tw-gap-3`). In page content, dialog footers and forms, put the
primary action first (on the start side). In headers and navigation areas, put it last.

### Icons

Use `startIcon` or `endIcon` with a `bwi-*` name. Don't put a `<bit-icon>` inside the button; its
spacing and color won't match.

```html
<button bitButton startIcon="bwi-plus">Add item</button>
<button bitButton endIcon="bwi-angle-right">Next</button>
```

### Block

Buttons size to their label by default. Use `block` when the button needs a fixed width; the label
wraps to two lines if it doesn't fit.

### Long-running actions

For submit buttons and actions that call the server, use the
[async actions directives](?path=/docs/component-library-async-actions-overview--docs) instead of
managing `loading` yourself.
