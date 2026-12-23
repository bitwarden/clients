## Usage

Use `bitIconButton` for an action shown as an icon with no visible text, such as a close button, a
row's options menu, or a copy action. If the action needs a text label, use
[`bitButton`](?path=/docs/component-library-button--docs). Icon buttons also appear inside the
[banner](?path=/docs/component-library-banner--docs),
[dialog](?path=/docs/component-library-dialogs--docs) and
[table](?path=/docs/component-library-table--docs).

Pick an icon that's understandable without a text label. The `label` shows as a tooltip on hover;
this is handled by the component.

Space multiple icon buttons 0.5rem apart (`tw-gap-2`).

### Button types

Pick the type by the action's meaning. Most types come in a solid, `Outline` and `Ghost` variant;
solid draws the most attention and ghost the least.

- **`primary`**: the highest-emphasis action on a page or in a section. Use sparingly.
- **`primaryGhost`**: the default, and the type for most icon buttons. Use another type only when
  the scenario or design guidance calls for it.
- **`secondary`**: standard actions on main backgrounds.
- **`subtle`**: lower-emphasis, supporting actions.
- **`danger`**: destructive actions such as delete or remove, commonly at the bottom right of a
  dialog.
- **`warning`**: actions that need caution before proceeding.
- **`success`**: positive or completing actions.
- **`contrast`**: on colored backgrounds, such as toasts, banners or colored sections.

Use `side-nav` for icon buttons on the side nav's background, such as the nav toggle and a nav
group's expand button. `unstyled` drops all color styles; only the close button in
`bit-nav-section-empty` uses it. `accentPrimary` is also available when the scenario or design
guidance calls for it.

### Sizes

Use `default` in most places. Use `small` where the button needs less padding around the icon, such
as in navigation, and `large` where it needs more prominence. Use `xsmall` for compact controls in
the side nav, such as a nav group's expand button.

### Berries

Place a [`<bit-berry>`](?path=/docs/component-library-berry--docs) inside the icon button, such as
to show that filters are applied. It's inset to overlap the icon's corner and hidden while the button
is disabled or loading. `default` and `large` icon buttons can show a status or count berry; `small`
and `xsmall` only a status berry, with no number.

```html
<button bitIconButton="bwi-sliders" label="Filters, 1 applied">
  <bit-berry [value]="1"></bit-berry>
</button>
```

### Long-running actions

For actions that call the server, use the
[async actions directives](?path=/docs/component-library-async-actions-overview--docs) instead of
managing `loading` yourself. `bitAction` swaps the icon for a spinner while the action runs.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001963-54496)

## Content

[confirm: draft] Write the `label` as a short action, in sentence case: "Copy username", "Options",
"Close". It's also the tooltip, so keep it to a few words.

## Accessibility

The `label` becomes the button's `aria-label` and its hover tooltip. What you're responsible for:

- **Always set `label`.** It's the only text alternative for the icon.
- **Include the berry in `label`.** The label replaces the button's content for screen readers, so
  a berry's meaning is only announced if the label says it.
- Everything in the [Button accessibility guidance](?path=/docs/component-library-button--docs)
  applies too.
