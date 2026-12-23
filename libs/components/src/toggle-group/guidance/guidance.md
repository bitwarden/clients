## Usage

Use a toggle group when users choose one option from a small set of closely related choices and
benefit from seeing them all at once: switching views or layouts, applying a simple filter, or
changing a display mode. For example, the Admin Console Members page filters members by status: all,
invited, needs confirmation, revoked. [confirm: for a choice inside a form, use radio buttons; for
filters in a `bit-table-v2` toolbar, use its filter chips.]

Don't use a toggle group when the options are numerous or complex, or need long labels. Use no more
than six toggles.

Keep one option selected at all times so the current state is clear. If `selected` is unset, the
component selects the first toggle.

Place the group close to the content or layout it controls.

Add a badge to a toggle to show how many items match that option.

### Width

- **Default:** the group fills its container, with equal-width toggles, below the `md` breakpoint
  (768px) and sizes to its content from `md` up. Use it for groups at the main content level.
- **`fullWidth`:** the group fills its container, with equal-width toggles.
- **`inline`:** the group always sizes to its content and never expands. Use it inside cards and other
  constrained layouts.

Labels never truncate. When the container is too narrow to fit the toggles, the group turns into a
dropdown, and returns when there's room again. `[(selected)]` works the same in every mode, so you don't need to handle
the dropdown separately.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001432-765)

## Content

- Keep toggle labels short and clear: one or two words.
- Keep labels grammatically consistent so users can compare options quickly. Avoid long phrases,
  mixed grammar and inconsistent wording.

## Accessibility

The group works as a radio group: arrow keys move between options, and screen readers announce the
group label, the selected option and the number of options. What you're responsible for:

- **A label.** Set `label` on `bit-toggle-group`. It names the radio group, and the dropdown when the
  group collapses, so you don't need different markup per mode.

```html
<bit-toggle-group label="People list filter"> ...toggles... </bit-toggle-group>
```
