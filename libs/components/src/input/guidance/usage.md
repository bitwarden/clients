## Usage

Put `bitInput` on an `<input>`, `<select>` or `<textarea>` inside a `<bit-form-field>`. It applies
the standard field styling and error handling.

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
