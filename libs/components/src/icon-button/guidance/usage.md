## Usage

Use `bitIconButton` for an action shown as an icon with no visible text, such as a close button, a
row's options menu, or a copy action. If the action needs a text label, use
[`bitButton`](?path=/docs/component-library-button--docs). Icon buttons also appear inside the
[banner](?path=/docs/component-library-banner--docs),
[dialog](?path=/docs/component-library-dialogs--docs) and
[table](?path=/docs/component-library-table--docs).

Space multiple icon buttons 0.5rem apart (`tw-gap-2`).

### Button types

Pick the type by the action's meaning. Most types come in a solid, `Outline` and `Ghost` variant;
solid draws the most attention and ghost the least.

- **`primary`**: the highest-emphasis action on a page or in a section. Use sparingly.
- **`secondary`**: standard actions on main backgrounds. [confirm: docs call this the go-to type,
  but the component's default is `primaryGhost`. Which should consumers reach for first?]
- **`subtle`**: lower-emphasis, supporting actions.
- **`danger`**: destructive actions such as delete or remove, commonly at the bottom right of a
  dialog.
- **`warning`**: actions that need caution before proceeding.
- **`success`**: positive or completing actions.
- **`contrast`**: on colored backgrounds, such as toasts, banners or colored sections.

[confirm: `accentPrimary`, `side-nav` and `unstyled` exist but aren't documented. When should each
be used?]

### Sizes

Use `default` in most places. Use `small` where the button needs less padding around the icon, such
as in navigation, and `large` where it needs more prominence. [confirm: `xsmall` exists (used in nav
group end slots) but isn't documented.]

### Long-running actions

[confirm: draft] For actions that call the server, use the
[async actions directives](?path=/docs/component-library-async-actions-overview--docs) instead of
managing `loading` yourself.
