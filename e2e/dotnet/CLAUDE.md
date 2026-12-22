# CLAUDE.md

Guidance for Claude Code when working in the .NET end-to-end suite (`e2e/dotnet/`). Playwright tests live in `../playwright` and use the `writing-end-to-end-tests` skill instead.

## Project Overview

Bitwarden's .NET end-to-end suite covering Web Vault, Desktop, Browser Extension, and CLI. Built with C#, Selenium, and NUnit.

The suite moves here from `bitwarden/test` in stages (QA-3014). If a file, project, or example these instructions name is missing, it hasn't moved yet. Stop and say so rather than creating a substitute.

## Essential Commands

Run from `e2e/dotnet/`. Changes only under `e2e/dotnet/` are verified with these instead of the repo's npm checks.

```bash
# Build the solution in e2e/dotnet/
dotnet restore && dotnet build

# Format
dotnet format
```

Run `npm run prettier` from the repo root for any Markdown or JSON touched.

## Project Structure

File references in these docs start at the repo root (`e2e/dotnet/...`). If Claude was started in `e2e/dotnet/`, drop that prefix. Glob patterns start with `**/` so they match from either place. `{Platform}` is the project suffix: `Web`, `Extension`, `Desktop`, or `CommandLine` for CLI. Tests go in `Bitwarden.{Platform}.Tests/` (e.g. `Bitwarden.Desktop.Tests/`) and page objects in `Bitwarden.{Platform}/PageObjects/`. CLI has no page objects.

- **Platform Projects** (`Bitwarden.{Platform}/`): Page objects, components, services
- **Test Projects** (`Bitwarden.{Platform}.Tests/`): Test classes inheriting TestBase
- **Core Project** (`Bitwarden.Core/`): Shared utilities, base classes, enums, models
- **API Projects** (`Bitwarden.API/`, `Bitwarden.API.Admin/`): Seeder wrappers and API controllers for test data setup/cleanup

## Core Principles

1. **Search First**: Always search for existing code before creating new
2. **Atomic Tests**: One behavior per test, independent execution
3. **Explicit Waits**: Never use `Thread.Sleep()`, use `Browser.Wait.Until()`
4. **Lazy Elements**: Use expression-bodied properties (`=>`) not field assignments (`=`)
5. **Deterministic**: No fallback logic, no silent error catching, fail explicitly. Every check must be able to fail: [e2e-dotnet-08-silent-failures.md](.claude/rules/e2e-dotnet-08-silent-failures.md)
6. **BiDi over CDP**: Prefer WebDriver BiDi (`Browser.BiDi.*`) over CDP for browser-protocol work
7. **Seeder First**: `// Arrange` data setup follows [e2e-dotnet-07-test-data-setup.md](.claude/rules/e2e-dotnet-07-test-data-setup.md)
8. **Lowest Tier**: Use the lowest subscription tier sufficient for the feature under test (Free over Premium over Enterprise)
9. **Tests Guard the Product**: Never edit a test to make failing product code pass. Changing an assertion, expected value, or wait, or removing a check, needs a stated reason that the test itself is wrong. Otherwise report the failure as a possible product bug.

## Code Review (forward to subagents)

Reviews of `gh pr diff` output may not load this file or the path-scoped rules. Before reviewing, `Read` every `e2e/dotnet/.claude/rules/*.md` file. Then:

1. Compare test assertions to the Testmo case steps when a tool that can read a case's steps is available. Otherwise ask the author for the case steps. If neither is possible, say in the review that the Testmo check was not done.
2. Grep for existing equivalents of new helpers and repeated blocks.
3. List callers of changed shared code.
4. Require proof the changed tests pass after the last test change, such as a CI run link or a screenshot of passing results.

## Required Test Attributes

Every test MUST have (ask user if not provided):

- `[Description("123456")]` - Testmo test case ID
- `[Category("Smoke")]` or `[Category("Regression")]`
- `[Team(Team.{TeamName})]` - team ownership

Preserve existing attributes through refactors. They drive test-tracking and CI filtering.

## Capability Gating (Optional)

Most tests run on every target and stay ungated. Gate a test **only** when it needs a capability, using `[RequiresCapability(...)]`. Mechanics and valid values: [test-examples.md](.claude/skills/e2e-dotnet-test-writing/references/test-examples.md).

## Rules

In `.claude/rules/`. Claude Code loads them on demand: rules 03, 05 and 08 whenever Claude works in `e2e/dotnet/`, and the others when it reads a C# file that matches their `paths:`.

- [01 Code style](.claude/rules/e2e-dotnet-01-code-style.md)
- [02 Test design](.claude/rules/e2e-dotnet-02-test-design.md)
- [03 Search first](.claude/rules/e2e-dotnet-03-search-first.md)
- [04 Element definitions](.claude/rules/e2e-dotnet-04-element-definitions.md)
- [05 Comments](.claude/rules/e2e-dotnet-05-comments.md)
- [06 Protocol preference](.claude/rules/e2e-dotnet-06-protocol-preference.md)
- [07 Test data setup](.claude/rules/e2e-dotnet-07-test-data-setup.md)
- [08 Silent failures](.claude/rules/e2e-dotnet-08-silent-failures.md)
- [09 Waits](.claude/rules/e2e-dotnet-09-waits.md)
- [10 Testmo alignment](.claude/rules/e2e-dotnet-10-testmo-alignment.md)

## Skills

`e2e-dotnet-automate-plan` / `e2e-dotnet-automate-execute` (new test from Gherkin), `e2e-dotnet-maintain-plan` / `e2e-dotnet-maintain-execute` (update tests for a product PR), `e2e-dotnet-test-writing`, `e2e-dotnet-page-object-maintenance`, `e2e-dotnet-api-maintenance` (Seeder and API wrappers). Agent: `e2e-dotnet-sdet`.

The skills, rules, references and agent live in `e2e/dotnet/.claude/`. Claude Code picks up the skills, rules and `/e2e-dotnet-*` commands once it works with a file here, whether it was started from the repo root or from `e2e/dotnet/`. The agent is found only when Claude starts in `e2e/dotnet/`. The `e2e-dotnet-sdet` agent runs as the main agent: `claude --agent e2e-dotnet-sdet` from `e2e/dotnet/`.

## On-Demand References

Load detailed patterns as needed:

- **Config decision rule**: [configuration-decision-rule.md](.claude/references/configuration-decision-rule.md)
- **Code examples**: [code-examples.md](.claude/references/code-examples.md)
- **Architecture details**: [architecture-overview.md](.claude/references/architecture-overview.md)
- **Utilities**: [utilities-reference.md](.claude/references/utilities-reference.md)
- **Platform mappings**: [platform-scope.md](.claude/references/platform-scope.md)
- **Common patterns**: [common-patterns.md](.claude/skills/e2e-dotnet-page-object-maintenance/references/common-patterns.md)

## Platform Quick Reference

See [platform-scope.md](.claude/references/platform-scope.md) for platform-to-project mappings, navigation patterns, and selector strategies.

## HTTP Client with Play ID

Use `HttpClientFactory` to create HTTP clients with automatic `x-play-id` header for parallel test isolation.

```csharp
using Bitwarden.Core.Utilities;

var client = HttpClientFactory.CreateRestClient(baseUrl);
var httpClient = HttpClientFactory.CreateHttpClient(baseUrl);
var playId = HttpClientFactory.PlayId;
```

Direct instantiation (`new RestClient()` or `new HttpClient()`) is blocked by compiler (RS0030).

## Gherkin Best Practices

Gherkin test cases should have the following elements:

- Background = sets the stage with all preconditions. Do not repeat these in Given
  - Preconditions as a single "and"-separated sentence
- Given = the starting point of the test action (not a restatement of Background)
  - Given should never repeat what is already stated in Background
  - If Background says "user is logged in", Given should not say "user is logged in"
  - Given moves the narrative forward from Background's established context
- When = the action being tested
- Then = the expected outcome
- And statements = must be on separate lines, not combined with Given/When/Then

### Example

```
[Smoke] User can create a new login item

Background: User has a Premium account and is logged into the Web Vault

Given the user navigates to the Vault tab
When the user submits a new login item with credentials
Then the login item is created successfully
And appears in the vault list
```
