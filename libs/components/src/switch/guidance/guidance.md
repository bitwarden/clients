## Usage

Use `bit-switch` for an on/off setting that takes effect immediately, without a confirmation step.
If the choice is only applied when the user saves or submits a form, use a checkbox instead.

Wrap the switch in `bit-form-control` (or `bit-form-control-card`) with a `bit-label`, and an
optional `bit-hint`. The switch spans the full width of its container. Use `bit-form-control` in
forms, and `bit-form-control-card` in standalone patterns, such as wizards, where the options need
more visual weight.

### Groups of switches

Use `bit-form-control-group` to show related switches together under a shared label, such as
notification preferences.

```html
<form [formGroup]="formObj">
  <bit-form-control-group>
    <bit-label>Notification preferences</bit-label>

    <bit-form-control-card icon="bwi-envelope">
      <bit-switch formControlName="emailNotifications"></bit-switch>
      <bit-label>Email notifications</bit-label>
      <bit-hint>Receive email updates for important activity</bit-hint>
    </bit-form-control-card>

    <bit-form-control-card icon="bwi-lock">
      <bit-switch formControlName="autoLock"></bit-switch>
      <bit-label>Auto-lock</bit-label>
      <bit-hint>Automatically lock after inactivity</bit-hint>
    </bit-form-control-card>
  </bit-form-control-group>
</form>
```

Each switch in a group still acts on its own: it binds its own `formControlName`, and the group holds
no shared value. The group can't validate across switches (such as "at least one must be on"). For
that, or when the group is saved as a batch, use checkboxes.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001048-6033)

## Content

- Write labels in 1–3 words, in sentence case, with no ending punctuation. The label should say
  what turning the switch on does. Avoid long labels like the one in the long label example.
- Put supporting detail in `bit-hint`, not the label. Use a hint only when the setting has
  non-obvious effects or formatting requirements.
- [confirm: name the setting rather than the action (e.g. "Auto-lock", not "Turn on auto-lock").]

## Accessibility

The switch renders a native checkbox with `role="switch"` and wires up its label and hint inside
`bit-form-control` and `bit-form-control-card`. What you're responsible for:

- **A label.** Always include a `bit-label`. A switch without one has no accessible name.

## Why

### Switches act immediately

A switch represents a setting that takes effect as soon as it's toggled, without a confirmation
step. A checkbox represents a selection that's applied with a separate action, such as Save. Raise
it when a form mixes immediate settings with ones that need a save.
