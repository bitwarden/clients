# Contributing to `@bitwarden/components`

## What Belongs Here

- This library holds low-level, domain-agnostic UI. Domain-coupled UI (ciphers, billing, onboarding tours) belongs in the owning team's folder; business logic belongs in services.
- Promote UI into this library once a second team needs it. Promotion usually requires rework first: decouple business logic and generalize inputs and slots.

## Requirements

- Contributions to this library **MUST** be made in a standalone PR, independent of changes to downstream apps or libraries. The only exception is when migrating existing consumers due to a breaking API or design change, which must be pre-approved by `@bitwarden/team-ui-foundation`.
- Breaking changes and non-obvious changes to consumer code **MUST** be called out explicitly in the PR description.
- Visual or behavioral changes **MUST** have Design sign-off and be documented in Figma.
- Every component **MUST** have Storybook coverage for each visual state and variant it supports. Stories are this library's primary documentation and visual regression surface, so prefer them over Jest rendering specs, which duplicate that coverage. Reserve Jest for non-rendering logic.
- Follow the [code style](./CODE_STYLE.md).

## Checking Downstream Impact

"No API change" doesn't mean no consumers are affected. Before changing a component's defaults, styles, or runtime behavior, search `apps/` and `libs/` for its usages and check how each is affected.

## Component Docs

Each component's docs are a short MDX page plus plain Markdown in a `guidance/` folder. Agents read
the Markdown directly; the MDX shows it in Storybook with `<Markdown>`. See `button/` for the
pattern.

- `<name>.mdx`: title, Controls, live examples, and the guidance (imported with `?raw`). Render
  `guidanceSection(guidance, "Usage")` above the examples and
  `guidanceWithoutSection(guidance, "Usage")` below them; both come from `@bitwarden/storybook`.
- `guidance/guidance.md`: these `##` sections, in this order, omitting any that don't apply:
  - `## Usage`: when to use it, when not to (naming the alternative), types, placement.
  - `## Content`: label and copy rules, only for components the consumer writes text for.
  - `## Accessibility`: only what the developer using the component has to do.
  - `## Why`: for rules a consumer might question, the reason, what it assumes, and when to raise
    it instead.
- `guidance/<topic>.md`: a "how do I…" topic too big for Usage, such as `popover/anchoring.md`.
- A second page in the same folder gets `<page>-guidance.md`.

Guidance is plain Markdown: `##` for the sections above and `###` within them, no JSX, and don't
repeat a heading used elsewhere on the same page. Write each sentence in one place. Don't restate inputs, types or defaults; Controls
and the code show those. Add the component to `.claude/rules/component-library.md`.
