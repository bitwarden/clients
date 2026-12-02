## Standalone buttons

For buttons that aren't part of a form. Write a handler (see Handlers in the
[overview](?path=/docs/component-library-async-actions-overview--docs)), then add `bitAction`:

```html
<button type="button" bitButton [bitAction]="refresh">Refresh</button>

<button type="button" bitIconButton="bwi-trash" label="Delete" [bitAction]="delete"></button>
```
