## Usage

The base card is a container with the standard card border, background and corner radius. In most
cases, use `<bit-card>` instead. The only thing `<bit-card>` adds is padding (1rem, or 1.5rem above
768px wide), so use the base card when the content needs its own padding, such as the web app's
report cards, whose image header runs to the card's edges.

### As a host directive

To give your own component the card styling on its host element, add `BaseCardDirective` to its
`hostDirectives`. Usually `<bit-base-card>` in a template is enough.

```ts
import { BaseCardDirective } from "@bitwarden/components";
```
