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
