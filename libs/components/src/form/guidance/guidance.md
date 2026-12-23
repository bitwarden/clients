## Usage

Build Component Library forms with [Angular Reactive Forms][reactive]: a native `<form>` element
bound to a `formGroup`. See [ADR-0001][adr-0001].

A form has one or more inputs and ends with one or two buttons.

### Sections and spacing

Group related inputs into sections when a form has many of them, as in the item type form.

- 1.5rem between form elements: `tw-mb-6` vertically, `tw-mr-6` horizontally.
- 3rem below a form section: `tw-mb-12`.
- 1rem between a section divider and the section title: `tw-my-4` on the title.
- Style section titles with `tw-text-lg`.
- A section has one, two or three columns. Never use more than three, and don't mix column layouts
  within one section. Pick the layout from the number and type of fields.

### Fields

A field is a label, a control and an optional hint. Field styling applies to every type: `text`,
`number`, `select`, `textarea`, `date` and so on.

Set the right `type` attribute (e.g. `email`, `number`) so browsers offer the matching controls and
validation, and mobile devices show the matching keyboard, such as a number keyboard for a number
field.

Use the default field `size` unless the form or flow calls for `large`.

Labels take an optional `end` slot for content that shouldn't truncate with a long label, such as an
info link button or a badge.

```html
<bit-label>
  Label text goes here
  <a href="#" slot="end" bitLink>
    <i class="bwi bwi-question-circle" aria-hidden="true"></i>
  </a>
</bit-label>
```

### Field or card controls

For checkboxes, radio buttons and switches, prefer the field form (`bit-form-control`) inside forms.
It's lightweight, so long forms with other field types stay consistent and easy to scan. Prefer the
card form (`bit-form-control-card`) in standalone patterns, such as wizards, where the options need
more visual weight.

### Radio groups

- Use radio buttons when users must select exactly one option from a set. Selecting one deselects
  the others in the group.
- Radio buttons always sit in a radio group: a main label plus radio buttons, each with its own
  label. The label's `end` slot works the same as on fields.
- Make the whole control and label clickable.
- Always have a default selected value.
- Helper text below each radio button is optional.
- More than four options without helper text: use a
  [select](?path=/docs/component-library-form-multi-select--docs) instead. Never use a radio group
  for more than five options, even with helper text.

### Checkboxes

- Use checkboxes when users can select one, several or none of a set of options, or to turn a
  single option on or off. A checkbox can stand alone or sit in a group.
- A group gets its own label and any required or validation logic for the field.
- Groups don't need a default selected value.
- Helper text can go below each checkbox.
- More than four options: use a
  [multi-select](?path=/docs/component-library-form-multi-select--docs) instead.

### Validation on submit

Validate on submit as well as on blur: users can submit without leaving a field, and some errors
only come from the server.

- Show a summary error near the submit button or at the top of the form (`bit-error-summary`).
- On success, confirm with a success toast.
- For server errors, a danger toast is fine. Give it 6 seconds plus 1 second for each additional 120
  words.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001048-4026),
[control inputs](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001048-6033)

[reactive]: https://angular.io/guide/reactive-forms
[adr-0001]: https://contributing.bitwarden.com/architecture/adr/reactive-forms

## Content

### Labels and placeholders

- Write labels in 1–3 words, in sentence case, with no ending punctuation. This applies to
  checkbox, radio and switch labels too.
- A placeholder is optional. Make it a clear instruction ("Enter email") or an example of the
  expected format ("name@company.com", "MM/DD/YYYY"). It never replaces a label.
- Keep prefix and suffix text brief, to clarify the expected format or unit, such as `https://` for
  a URL. Don't repeat the label.
- Use prefix and suffix icons that are universally recognizable. Pair them with a label or
  placeholder if the meaning may not be clear.
- Label icon buttons in a field's prefix or suffix as "{Action} {field label}", e.g. "Copy
  username".

### Hints and errors

- Use a hint sparingly, only when the field needs more context to complete, and keep it short
  ("Maximum 50 characters"). For a checkbox, radio or switch, use one only when the choice has
  non-obvious effects or formatting requirements.
- When whether a field is required depends on another field, say so in the hint, e.g. "Billing
  email is required if owned by a business".
- Make errors specific and actionable. Instead of "Invalid input", say what went wrong and how to
  fix it: "Enter a valid email address". An error replaces the hint; that's handled by the
  component.
- End hints and errors with punctuation only when they're full sentences.
- Format read-only values clearly, and make them easy to copy if the user may need them.

## Accessibility

`bit-form-field` links hints and errors to the control with `aria-describedby`, marks invalid
controls with `aria-invalid`, adds the required marker, prefixes errors with an icon, and shows
errors only once a field is touched. What you're responsible for:

- **Icon buttons in fields.** Give prefix and suffix icon buttons a `label` (or `appA11yTitle`).
- **Error summary on submit.** It must be announced after submit, even if it was already on screen;
  `bit-error-summary` is an assertive live region.
- **Contrast in custom fields.** Field inputs need 3:1 contrast with the form's background.

## Why

### Reactive forms only

See [ADR-0001](https://contributing.bitwarden.com/architecture/adr/reactive-forms).

### No validation until a field is touched

Screen reader users can read the whole form without errors interrupting them.

### At most three columns per section

[confirm: reason not written down. Likely: more columns make fields too narrow and the reading
order unclear. Raise it for a dense admin layout that needs more.]
