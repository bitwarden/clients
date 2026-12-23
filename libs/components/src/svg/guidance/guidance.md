## Usage

Use `bit-svg` for multi-color illustrations, such as the `pageIcon` of an
[AnonLayout](?path=/docs/component-library-anon-layout--docs). For a single-color icon from the
Bitwarden icon font, use `bit-icon` with a `bwi-*` `name` instead.

Designers attach new SVGs to the Jira task, minified with a tool like
[SVGOMG](https://jakearchibald.github.io/svgomg/). Keep SVGOMG's "Remove viewbox" option off so the
SVG can scale.

### Adding an SVG

1. Format the SVG (with your editor or a tool like
   [SVG Formatter Beautifier](https://codebeautify.org/svg-formatter-beautifier)) so classes are easy
   to apply.
2. Save it as `<name>.icon.ts` in `libs/assets/src/svg/svgs/` and export it from that folder's
   `index.ts`.
3. Wrap the markup in the `svg` tag:

   ```ts
   import { svg } from "../svg";

   export const ExampleIcon = svg`<svg … </svg>`;
   ```

4. Replace hardcoded `stroke` and `fill` colors with Tailwind classes (see Colors below).
5. If the SVG has a
   [viewBox](https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/viewBox), remove its `width`
   and `height` so it scales to its container. An AnonLayout `pageIcon` must scale.
6. Replace generic `clipPath` ids (such as `id="a"`) with unique ones, and update the
   `clip-path="url(#…)"` that references them.
7. Check it against Figma in both the light and dark themes.

### Colors

Stroke colors a path's outline; fill colors its inside. Common colors:

| Hardcoded value | Stroke class                            | Fill class                            | Variable                              |
| --------------- | --------------------------------------- | ------------------------------------- | ------------------------------------- |
| `#0D43AF`       | `tw-stroke-illustration-stroke`         | `tw-fill-illustration-stroke`         | `--color-illustration-stroke`         |
| `#FFFFFF`       | `tw-stroke-illustration-fill-primary`   | `tw-fill-illustration-fill-primary`   | `--color-illustration-fill-primary`   |
| `#BEDBFF`       | `tw-stroke-illustration-fill-secondary` | `tw-fill-illustration-fill-secondary` | `--color-illustration-fill-secondary` |
| `#EEF6FF`       | `tw-stroke-illustration-fill-tertiary`  | `tw-fill-illustration-fill-tertiary`  | `--color-illustration-fill-tertiary`  |
| `#2CDDE9`       | `tw-stroke-illustration-fill-accent`    | `tw-fill-illustration-fill-accent`    | `--color-illustration-fill-accent`    |
| `#175DDC`       | `tw-stroke-illustration-logo`           | `tw-fill-illustration-logo`           | `--color-illustration-logo`           |

For a color not listed:

- **Figma:** select the path and read its color name in the Colors panel. `Color/Illustration/Stroke`
  maps to `--color-illustration-stroke`, so the classes are `tw-stroke-illustration-stroke` and
  `tw-fill-illustration-stroke`.
- **`tw-theme.css`:** search for the hex to find its palette variable (e.g. `--color-brand-800`),
  then find the illustration variable that uses it.

### Rendering

Import the const into your component and pass it to `content`:

```ts
import { ExampleIcon } from "@bitwarden/assets/svg";
import { SvgModule } from "@bitwarden/components";

@Component({
  selector: "app-example",
  imports: [SvgModule],
  templateUrl: "./example.component.html",
})
export class ExampleComponent {
  protected readonly Icons = { ExampleIcon };
}
```

```html
<bit-svg [content]="Icons.ExampleIcon"></bit-svg>
```

## Accessibility

`bit-svg` is decorative (`aria-hidden`) by default. If the SVG carries meaning that isn't in nearby
text, give it an `ariaLabel`; it then renders with `role="img"`.

```html
<bit-svg [content]="Icons.ExampleIcon" ariaLabel="Your label here"></bit-svg>
```
