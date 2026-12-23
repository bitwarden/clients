## Usage

A bordered card with an optional leading icon, a `bit-label`, a `bit-hint` and trailing content. It
gives cards in a list one look, whatever they hold.

- For a switch, checkbox or radio, use
  [`bit-form-control-card`](?path=/docs/component-library-form-switch--docs). It is built on this
  card and connects the control: the whole card toggles it, and the control is labelled and
  described by the card's text.
- Use `bit-control-card` directly when the trailing content is an action, such as a button, that
  sits in a list of form control cards.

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
