## Usage

Put `bitInput` on an `<input>`, `<select>` or `<textarea>` inside a `<bit-form-field>`. It applies
the standard field styling and error handling.

- An `<input>` for short, single-line values, such as names, passwords and URIs.
- `<input type="number">` for numeric values, such as quantities, limits and durations.
- A `<textarea>` for longer, multi-line text, such as notes, descriptions and comments.
- For search, use [`bit-search`](?path=/docs/component-library-form-search--docs) instead.

```html
<bit-form-field>
  <bit-label>...</bit-label>
  <input bitInput formControlName="..." />
  <bit-hint>...</bit-hint>
</bit-form-field>
```

### Errors on disabled inputs

Disabled inputs hide errors by default. To show them for a specific validation case, set
`[showErrorsWhenDisabled]="true"`:

```html
<input bitInput formControlName="..." [showErrorsWhenDisabled]="true" />
```

Disabling a `FormControl` clears its validation errors, so set them again after disabling:

```ts
this.form.controls.exampleFormControl.setErrors({
  error: { message: this.i18nService.t("...") },
});
```

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001048-4026)
