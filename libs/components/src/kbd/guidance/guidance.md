## Usage

Use `bit-kbd` to show a keyboard shortcut hint next to the control it triggers, such as the `⌘ F`
hint inside [Search](?path=/docs/component-library-form-search--docs). For a search field, set
`useKeyShortcuts` on `bit-search` instead of adding `bit-kbd` yourself.

[confirm: when not to use. Draft: don't use it for shortcuts that aren't wired up, or to style
keys inside running text.]

### Keys

Pass the shortcut in press order. Each entry renders as written, so pass the label you want shown
(`"F"`, `"Esc"`, `"Shift"`).

### The `modifier` token

Pass `"modifier"` to show the platform's primary modifier: `⌘` on macOS, `Ctrl` elsewhere. The
component detects the platform for you.

### Localized key labels

`Esc`, `Escape`, `Ctrl`, `Control` and `Command` (in any case) render as the local legend, such as
`Strg` on German keyboards. Other entries render as written, and `⌘` is never translated.

## Accessibility

The component is presentational and not focusable. What you're responsible for:

- **Hide the hint, announce the shortcut.** The hint repeats what the control already conveys. Hide
  it with `aria-hidden="true"` on a wrapper, and set `aria-keyshortcuts` on the control itself.
  [Search](?path=/docs/component-library-form-search--docs) does this for you with
  `useKeyShortcuts`.

```html
<input type="search" aria-keyshortcuts="Control+f Meta+f" />
<span aria-hidden="true">
  <bit-kbd [keys]="['modifier', 'F']" />
</span>
```

- **Use UI Events key names.** `aria-keyshortcuts` takes [UI Events](https://www.w3.org/TR/uievents-key/)
  key names, not the labels shown in the hint, and they're never translated. Tokens name physical keys: a shortcut on the `f` key
  is `Control+f`; `Control+F` means Ctrl+Shift+F. Modifiers are always `Alt`, `Control`, `Shift`,
  `Meta` or `AltGraph`.
- **Adapt for other keyboard layouts.** If the shortcut's key sits elsewhere, or needs a different
  modifier, on another layout, update both the attribute and the key handler.
