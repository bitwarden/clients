## Accessibility

Icons are decorative (`aria-hidden`) by default. What you're responsible for:

- **An `ariaLabel` when the icon carries meaning** that no nearby text gives, such as a status icon.
  Leave it off when text next to the icon says the same thing.

```html
<bit-icon name="bwi-lock" [ariaLabel]="'Secure lock'" />
```
