## Usage

[confirm: when to use was never written. Draft:] Use a checkbox for an option the user turns on or
off and saves with a form. Use a switch when the option takes effect immediately, and radio buttons
to pick one option from a set.

### Checkbox groups

Use `bit-form-control-group` for several related checkboxes that are validated together as one form
field. The group binds to an array form control; each checkbox's `[value]` is added to or removed
from the array as it's checked.

Use a checkbox group when:

- The selection is saved with a form submit.
- At least one option must be selected (`Validators.required` on the group control enforces this).
- The options are independent; any combination is valid.

Use switches instead when each option should take effect immediately, without a save.

```html
<bit-form-control-group formControlName="features">
  <bit-form-control-card>
    <input type="checkbox" bitCheckbox [value]="'featureA'" />
    <bit-label>Feature A</bit-label>
  </bit-form-control-card>
  <bit-form-control-card>
    <input type="checkbox" bitCheckbox [value]="'featureB'" />
    <bit-label>Feature B</bit-label>
  </bit-form-control-card>
</bit-form-control-group>
```

### Opting out of group selection (not recommended)

A checkbox in a group without `[value]` acts as a standalone control with its own
`formControlName`, ignoring the group's selection. If a card doesn't need group selection, place it
outside the group instead.

### Leading element

A form control card can show an element before the label. For an icon, use the `icon` input; it
renders a `bit-icon-tile` that turns gray when the control is disabled.

```html
<bit-form-control-card icon="bwi-clock">
  <input type="checkbox" bitCheckbox formControlName="checkbox" />
  <bit-label>Enable feature</bit-label>
</bit-form-control-card>
```

For anything else, project it into the `start` slot. If you set both, `icon` wins. The card keeps
the element top-aligned when the label wraps, so you only size and color the element.

```html
<bit-form-control-card>
  <bit-svg
    slot="start"
    [content]="lockIcon"
    aria-hidden="true"
    class="tw-w-9 tw-text-fg-brand"
  ></bit-svg>
  <input type="checkbox" bitCheckbox formControlName="checkbox" />
  <bit-label>Enable feature</bit-label>
</bit-form-control-card>
```
