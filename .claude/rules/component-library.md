---
paths:
  - "**/*.html"
  - "**/*.component.ts"
  - "**/*.directive.ts"
---

# Component Library

How to use `@bitwarden/components` in apps and feature libraries. Rules for building components inside the library live in [libs/components/CODE_STYLE.md](../../libs/components/CODE_STYLE.md).

- Use an existing CL component or directive before writing your own markup. Everything exported is in `libs/components/src/index.ts`.
- Don't use components marked `@deprecated`; use the replacement the tag names. If it names none, ask before using it.
- Implement each component's documented states and accessibility requirements.
- Use `bitTypography` for text that matches a typography style, not Tailwind font-size or weight classes on a plain element.
- On `bit-icon`, use the `fixedWidth` input, not `bwi-fw`. Size icons with Tailwind classes, not `bwi-sm`.
- Use Tailwind classes, not `[style]` bindings or inline `style`, for anything Tailwind covers.
- Before writing your own ARIA or focus handling, check `libs/components/src/a11y/` (`appA11yTitle`, `bitAutofocusFallback`, the router focus manager) and the CDK (`cdkTrapFocus`, `LiveAnnouncer`).
- Don't announce a change the user just made with a native control; the control already announces it.
