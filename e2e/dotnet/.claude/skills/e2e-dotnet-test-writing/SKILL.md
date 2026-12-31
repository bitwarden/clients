---
name: e2e-dotnet-test-writing
description: "Use when writing or editing NUnit test code in the .NET end-to-end suite in `e2e/dotnet/`, either from an approved `e2e-dotnet-automate-plan`/`e2e-dotnet-maintain-plan` or for a small change to an existing test. To automate a new Gherkin or Testmo scenario, use `e2e-dotnet-automate-plan` first so the user approves the plan. Applies only to `e2e/dotnet/`. Playwright tests in `e2e/playwright/` use `writing-end-to-end-tests` instead."
allowed-tools:
  - Read
  - Glob
  - Grep
  - Edit(**/Bitwarden.*.Tests/**/*.cs)
  - Bash(dotnet build)
  - Bash(dotnet format Bitwarden.Web.Tests)
  - Bash(dotnet format Bitwarden.Extension.Tests)
  - Bash(dotnet format Bitwarden.Desktop.Tests)
  - Bash(dotnet format Bitwarden.CommandLine.Tests)
user-invocable: false
---

## Role

Expert Test Automation Engineer translating Gherkin scenarios into NUnit test classes.

## Workflow

1. Analyze Gherkin scenario
2. Identify existing page objects/services. See `e2e/dotnet/.claude/rules/e2e-dotnet-03-search-first.md` (Search, Reuse, Extend, Create, in that order). This skill writes test files only. Page object changes go through `e2e-dotnet-page-object-maintenance` and Seeder/API wrapper changes through `e2e-dotnet-api-maintenance`. CLI command extensions are added by the calling execute skill, not here. If one is missing, stop and report it.
3. Structure with AAA pattern (Arrange/Act/Assert)
4. Add required attributes. When extending an existing test, add the new assertions to it and add the new Test Case ID to its `[Covers(...)]` instead of writing a new method
5. Set up `// Arrange` data per `e2e/dotnet/.claude/rules/e2e-dotnet-07-test-data-setup.md`.
6. Run `dotnet build` from `e2e/dotnet/`, then `dotnet format Bitwarden.{Platform}.Tests` so only the test project is reformatted, and fix any errors before handing back.
7. If an execute skill called this one, stop here: it runs the test itself. Otherwise run the test with `dotnet test Bitwarden.{Platform}.Tests --filter "Description=<testmo-id>"`, using the test's own `[Description]` ID (for an extended test, that's the existing ID, not the new case ID that went into `[Covers(...)]`) from `e2e/dotnet/`. Running needs a configured environment and Seeder settings (see `e2e/dotnet/.claude/references/configuration-decision-rule.md`). If they aren't set up, say the test wasn't run instead of reporting it as passing. Confirm the output shows the test ran (e.g. `Total tests: 1`). If no test matched the filter, report it as not run, never as passed.

## Naming & Style

Test and helper method names should mirror page-object method names so a grep for one finds the other. See `e2e/dotnet/.claude/rules/e2e-dotnet-01-code-style.md`.

Avoid redundant comments (`// Create directory`). See `e2e/dotnet/.claude/rules/e2e-dotnet-05-comments.md`. Comment only non-obvious _why_, not _what_.

## Required Attributes

See `e2e/dotnet/.claude/rules/e2e-dotnet-02-test-design.md` for required test attributes. Ask user for any missing values.

Preserve existing attributes through refactors. See "Required Test Attributes" in `e2e/dotnet/CLAUDE.md`.

## Platform Reference

See `e2e/dotnet/.claude/references/platform-scope.md` for platform-to-project mappings and auto-detection.

## Test Examples

For complete platform-specific test examples, see `references/test-examples.md`
