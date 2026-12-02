## In forms

Handlers work the same as for standalone buttons (see Handlers in the
[overview](?path=/docs/component-library-async-actions-overview--docs)).

### Submit buttons

Put `bitSubmit` on the form in place of `(ngSubmit)`, and add `bitFormButton` to the submit button
alongside `bitButton`:

```html
<form [formGroup]="formGroup" [bitSubmit]="submit">
  ...
  <button type="submit" bitButton bitFormButton>{{ "submit" | i18n }}</button>
</form>
```

While the task runs, the form is disabled. That means `formGroup.invalid` returns `true` after the
handler's first `await`, even if the form is valid. Check validity at the start:

```ts
submit = async () => {
  if (this.formGroup.invalid) {
    return;
  }

  await this.keyService.encrypt(/* ... */);
  // `formGroup.invalid` is always `true` from here on
  await this.apiService.post(/* ... */);
};
```

### Other buttons in a form

For a button in a form that isn't the submit button, such as Delete, add `bitFormButton` and
`bitAction`. The form still needs `bitSubmit`, which coordinates the buttons: while one task runs, the
other buttons and form submission are disabled.

```html
<form [formGroup]="formGroup" [bitSubmit]="submit">
  ...
  <button type="button" bitButton bitFormButton [bitAction]="delete">Delete</button>
  <button
    type="button"
    bitIconButton="bwi-star"
    bitFormButton
    label="Favorite"
    [bitAction]="favorite"
  ></button>
</form>
```

`bitFormButton` needs a button directive such as `bitButton` or `bitIconButton` on the same element.

### Submitting a disabled form

By default a disabled form can't submit. To allow it, set `allowDisabledFormSubmit`:

```html
<form [formGroup]="formGroup" [bitSubmit]="submit" [allowDisabledFormSubmit]="true">...</form>
```
