## Accessibility

The group works as a radio group: arrow keys move between options, and screen readers announce the
group label, the selected option and the number of options. What you're responsible for:

- **A label.** Set `label` on `bit-toggle-group`. It names the radio group, and the dropdown when the
  group collapses, so you don't need different markup per mode.

```html
<bit-toggle-group label="People list filter"> ...toggles... </bit-toggle-group>
```
