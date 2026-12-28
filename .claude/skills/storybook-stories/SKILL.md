---
name: storybook-stories
description: Writes or edits a Storybook story for an Angular component in the Bitwarden clients monorepo. Use when the user asks to "add a story", "write stories", "update a story", "fix a story", "storybook this", "add storybook coverage", when editing a `*.stories.ts` file, or when another skill hands off a component that needs one.
---

# Writing a Storybook story

`<name>.stories.ts` beside the component, with a title that mirrors where it lives. One story for
the main state and one for each visibly distinct state.

```ts
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { ExampleComponent } from "./example.component";

export default {
  title: "<Area>/<Feature>/<Component>",
  component: ExampleComponent,
  decorators: [
    // Root-level providers: router, animations, anything a providedIn: "root" service needs.
    applicationConfig({ providers: [] }),
    // Component-level mocks for the services the component injects.
    moduleMetadata({ imports: [ExampleComponent], providers: [] }),
  ],
} as Meta<ExampleComponent>;

type Story = StoryObj<ExampleComponent>;

/** Shown on the docs page. */
export const Default: Story = { args: {} };
```

Mock injected services as plain objects with only the members the component uses, in
`moduleMetadata`. Anything a `providedIn: "root"` service consumes, plus the router and animations,
goes in `applicationConfig` as in the template.

Repo specifics:

- i18n: provided for you. `.storybook/preview.tsx` gives every story real `en` strings, the app's
  own catalog for app stories and all three merged for libs, and a missing key throws. Don't
  provide `I18nService` or import `PreloadedEnglishI18nModule` unless the story needs different
  text.
- Figma: `parameters: { design: { type: "figma", url: "<Figma URL>" } }` on the `Meta` when the
  component has a design.
- Feature flags: `enabledFlags(FeatureFlag.X)` in the story's `globals`, from
  `@bitwarden/storybook`. Don't mock `ConfigService` just for flags. The global mock only has
  `getFeatureFlag$`/`getFeatureFlag`, so provide your own if the component reads anything else.
- Dialogs: provide `DIALOG_DATA` and `DialogRef`. `bit-simple-dialog` also needs
  `provideNoopAnimations()`, or its `@fadeIn` trigger throws.
- `formatArgsForCodeSnippet(args)` from `@bitwarden/storybook` inside a `render` template keeps
  the docs snippet in sync with `args`.
- `.storybook/main.ts` lists story globs per lib and app; add the pair if the location is
  missing. The Lit components under `apps/browser/src/autofill/content/components` have their own
  Storybook and this skill does not cover them.

Rules:

- Story data is invented. Nothing that resembles real vault data.
- Never show the real clock. Build dates from `STORY_NOW` in `@bitwarden/storybook`, including
  in `args` and decorators, which are evaluated at module load before any `beforeEach` runs.
- A component that reads `Date.now()` itself gets `beforeEach: startClockAtStoryNow` on the `Meta`.
  It moves `Date.now()` but not `new Date()`. One that ticks its own clock gets offsets from
  `liveFromNow` inside a provider factory, so they're read at render time. Relative output
  ("2h left") from `Date.now() + offset` is stable and needs neither.
- A stubbed `ActivatedRoute` or `provideRouter([])` breaks relative `routerLink`s and
  `bit-breadcrumbs`. Route for real: `provideRouter(routes, withHashLocation())`, a
  `<router-outlet>` template, and a decorator that sets `window.location.hash` per story (see
  `grep -rl withHashLocation --include='*.stories.ts' .`). Check the markup: exactly one crumb
  carries `aria-current="page"`, and none when the trail ends at the page title.

Verify in Storybook at `http://localhost:6006/iframe.html?id=<kebab-title>--<kebab-story>`,
starting `pnpm run storybook` if it isn't running. A type error anywhere in the bundle fails every
story, so the file the overlay names may not be yours.
