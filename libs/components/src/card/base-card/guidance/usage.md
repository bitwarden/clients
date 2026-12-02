## Usage

The base card is a container with the standard card border, background and corner radius. In most
cases, use `<bit-card>` instead. [confirm: when should a consumer pick the base card over
`<bit-card>`?]

### As a host directive

To give your own component the card styling on its host element, add `BaseCardDirective` to its
`hostDirectives`. Usually `<bit-base-card>` in a template is enough.

```ts
import { BaseCardDirective } from "@bitwarden/components";
```
