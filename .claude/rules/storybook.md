---
paths:
  - "apps/web/**/*.component.ts"
  - "apps/browser/**/*.component.ts"
  - "apps/desktop/**/*.component.ts"
  - "bitwarden_license/**/*.component.ts"
  - "libs/**/*.component.ts"
  - "**/*.stories.ts"
---

# Storybook

Every visible change is visible in a story. When you change what something looks like, there must
be a story where a reviewer can open that state directly, without clicking through other UI to
reach it. Add or update whichever story makes that true, in a `*.stories.ts` beside the component.

The test is what a reviewer can see, not which files have a story:

- A sub-part of a compound component is already visible in its parent's stories.
- A routing shell, or a component with no visible UI of its own, has nothing to show.
- A page gets a story when its own layout or composition changes. A change to one of its
  children belongs in that child's story.
- A state that only appears deep in a flow still needs a story.

Whenever you write or edit a story, load the `storybook-stories` skill.
