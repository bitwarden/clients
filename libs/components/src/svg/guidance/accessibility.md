## Accessibility

`bit-svg` is decorative (`aria-hidden`) by default. If the SVG carries meaning that isn't in nearby
text, give it an `ariaLabel`; it then renders with `role="img"`.

```html
<bit-svg [content]="Icons.ExampleIcon" ariaLabel="Your label here"></bit-svg>
```
