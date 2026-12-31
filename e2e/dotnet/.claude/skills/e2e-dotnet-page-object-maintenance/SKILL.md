---
name: e2e-dotnet-page-object-maintenance
description: "Use when creating or updating C# page objects, components, or element selectors under `e2e/dotnet/Bitwarden.{Web,Desktop,Extension}/PageObjects/` in the .NET end-to-end suite, e.g. 'add a button to the .NET Web vault page object', 'create an e2e/dotnet page object for X', 'update this selector in e2e/dotnet'. Not for Angular feature work in `apps/` or `libs/`. The one app edit it may make is adding a `data-testid` attribute to a component template. Playwright page helpers in `e2e/playwright/` use `writing-end-to-end-tests` instead."
allowed-tools:
  - Read
  - Glob
  - Grep
  - Edit(**/Bitwarden.*/PageObjects/**/*.cs)
  - Bash(dotnet build)
  - Bash(dotnet format Bitwarden.Web)
  - Bash(dotnet format Bitwarden.Extension)
  - Bash(dotnet format Bitwarden.Desktop)
user-invocable: false
---

## CRITICAL: Search First

See `e2e/dotnet/.claude/rules/e2e-dotnet-03-search-first.md`. Search for existing patterns before writing ANY code.

## Platform Reference

See `e2e/dotnet/.claude/references/platform-scope.md` for platform-to-project mappings and auto-detection.

## Element Declaration

Elements MUST be expression-bodied properties (`=>`), not field initializers (`=`). See `e2e/dotnet/.claude/rules/e2e-dotnet-04-element-definitions.md`. Fields cache stale references and break on DOM updates.

## Browser Protocol

For network interception, console/log capture, shadow DOM, preload scripts, or trusted input, prefer WebDriver BiDi over CDP. Web currently has only a `Prompt` BiDi service, so those cases need a new Web BiDi service following the ones in `Bitwarden.Extension/Services/BiDi/`. See `e2e/dotnet/.claude/rules/e2e-dotnet-06-protocol-preference.md`.

## Selector Priority

1. `data-testid` (most stable)
2. `formcontrolname`
3. ID
4. CSS selector
5. XPath (last resort; text XPath such as `//button[normalize-space()='Submit']` breaks when copy is translated)

The suite now lives in `clients`, so prefer adding a `data-testid` to the app template in the same change over a fragile selector. That attribute is the only app edit this skill makes. It is outside the pre-approved paths, so expect a permission prompt. A new `data-testid` exists only in app builds that include this change, so run the test against such a build. Against an older deployment the element is missing, which is not a product bug: report the test as not run until a build with the attribute is deployed. The Playwright skill (`writing-end-to-end-tests`) also adds a `data-testid` to the component template when it needs one. Same order as `e2e/dotnet/.claude/references/platform-scope.md`.

## Method Naming

- **Actions**: name the user's goal, e.g. `SubmitNewLoginItem()`, `SearchVaultFor(name)`, `LogIn(password)`
- **State checks**: name what is true, e.g. `ItemExists(name)`, `IsPolicyEnabled(type)`
- **User intent**: prefer names that describe what the user attempts (`AttemptToGoToVault`) over mechanics

Method names should mirror the vocabulary tests use, so a grep for one finds the other. See `e2e/dotnet/.claude/rules/e2e-dotnet-01-code-style.md` for naming conventions and method-size guidance.

Return `this` for chaining or next page object for navigation.

## Extract Reusable Properties

When tests repeatedly navigate the same element chain, extract a named property on the page object (e.g., `FirstPendingRequest`) instead of inlining the chain in each test. See `e2e/dotnet/.claude/rules/e2e-dotnet-01-code-style.md`.

## Code Examples

For detailed platform-specific examples, see `e2e/dotnet/.claude/references/code-examples.md`

## Common Patterns

For wait strategies, file downloads, and anti-patterns, see `references/common-patterns.md`

## Done When

`dotnet build` and `dotnet format Bitwarden.{Platform}` run from `e2e/dotnet/` succeed, or the only remaining build errors are in test-project callers. List those callers (rule 01) and hand them to `e2e-dotnet-test-writing`.

If a `data-testid` was added under `apps/` or `libs/`, also run `npx eslint <file>` and `npx prettier --check <file>` on that template from the repo root and fix what they report.
