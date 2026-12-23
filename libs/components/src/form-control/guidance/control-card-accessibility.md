## Accessibility

`bit-control-card` does not connect its content to the label. A button keeps its own name, so
describe it with the card's label and hint through `describedBy`:

```html
<bit-control-card #card icon="bwi-refresh">
  <bit-label>Sync vault</bit-label>
  <bit-hint>Last sync: 12/14/2026, 9:41 AM</bit-hint>
  <button type="button" bitButton size="small" [attr.aria-describedby]="card.describedBy()">
    Sync now
  </button>
</bit-control-card>
```

Never set `labelFor` to a button. A `<label for>` can give the button the label's text as its name
in place of its own, and clicking the label presses the button. `labelFor` is only for form fields,
such as a select.
