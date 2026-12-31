---
name: e2e-dotnet-automate-execute
description: "Executes the test automation plan from /e2e-dotnet-automate-plan. Creates page objects and generates test code in the .NET end-to-end suite. Applies only to `e2e/dotnet/`. Playwright tests in `e2e/playwright/` use `writing-end-to-end-tests` instead."
allowed-tools:
  [
    Read,
    Edit(**/Bitwarden.*/**/*.cs),
    Glob,
    Grep,
    Bash(dotnet build),
    Bash(dotnet format Bitwarden.Core),
    Bash(dotnet format Bitwarden.API),
    Bash(dotnet format Bitwarden.API.Admin),
    Bash(dotnet format Bitwarden.Web),
    Bash(dotnet format Bitwarden.Extension),
    Bash(dotnet format Bitwarden.Desktop),
    Bash(dotnet format Bitwarden.CommandLine),
    Bash(dotnet format Bitwarden.Web.Tests),
    Bash(dotnet format Bitwarden.Extension.Tests),
    Bash(dotnet format Bitwarden.Desktop.Tests),
    Bash(dotnet format Bitwarden.CommandLine.Tests),
    Skill(e2e-dotnet-page-object-maintenance),
    Skill(e2e-dotnet-test-writing),
    Skill(e2e-dotnet-api-maintenance),
    AskUserQuestion,
    TaskCreate,
    TaskUpdate,
    TaskList,
    TaskGet,
  ]
user-invocable: true
disable-model-invocation: true
---

## Purpose

Executes the test automation plan produced by `/e2e-dotnet-automate-plan`. Creates or updates page objects, writes test methods, and validates the build.

**Prerequisite**: Run `/e2e-dotnet-automate-plan` first to generate an approved plan. This command reads the plan from the current conversation context.

## Workflow

### Step 0: Verify Plan Exists

Check the conversation context for a completed `/e2e-dotnet-automate-plan` output. The plan must include:

- Collected arguments (Gherkin, optional capabilities, test case ID, team, category, coverage IDs)
- Platform detection result
- Test class decision (Action: extend existing test, add to existing class, or create new class, plus the target file path)
- Page object assessment (each marked Exists, Needs elements, or Missing), or the CLI command extensions (each Exists or Missing)
- Test Data Setup (setup method, `Seeded*` helpers to reuse, wrappers to add, or "None")
- Proposed test method name and attributes

**If no plan is found**: Inform the user and suggest running `/e2e-dotnet-automate-plan` first.

### Step 1: Create/Update Page Objects (if needed)

Invoke `e2e-dotnet-page-object-maintenance` skill (auto-detects platform) for each page object the plan marks **Missing** (create it) or **Needs elements** (add the named elements). Skip rows marked **Exists**.

**Before creating**: Search `**/Bitwarden.{Platform}/PageObjects/**/*.cs` for existing page objects (verify plan assessment is still accurate). `{Platform}` is defined in `e2e/dotnet/.claude/references/platform-scope.md`. For CLI, which has no page objects, add each command extension the plan marks **Missing** directly in `Bitwarden.CommandLine/Extensions/CommandExtensions/`, following its sibling extensions, instead of invoking page-object maintenance.

### Step 1b: Add Seeder/API Wrappers (if needed)

Invoke `e2e-dotnet-api-maintenance` for each wrapper the plan's "Test Data Setup" section lists under **Wrappers to add**.

### Step 2: Write the Test

Invoke `e2e-dotnet-test-writing` skill (auto-detects platform) with:

- Gherkin scenario from the plan
- Target test class path (existing or new, as decided in the plan)
- Test case ID, team, category, coverage IDs from the plan
- Optional capabilities. Have e2e-dotnet-test-writing emit one `[RequiresCapability(...)]` per capability the plan lists, at the class or method level the plan states (method level when adding to an existing class unless the plan says otherwise), treating a plan Capabilities row of "None" or empty as no attribute, per `e2e/dotnet/.claude/skills/e2e-dotnet-test-writing/references/test-examples.md`
- Proposed test method name from the plan, or the existing test method when the plan says to extend one
- Clear instruction matching the plan's Action: "Extend existing test" (add the new Then/And assertions to the named test and this Test Case ID to its `[Covers(...)]`), "Add test method", or "Create new test class"

**Before adding to an existing class, check its class-level `[RequiresCapability(...)]` and those of any base fixture it inherits** (follow the `: BaseType` chain, the attribute is `Inherited`) (see `e2e/dotnet/.claude/skills/e2e-dotnet-test-writing/references/test-examples.md`). If it doesn't fit the new test, stop and ask the user with `AskUserQuestion` before changing the approved test class. Propose a new class name and path derived from the sibling classes in the same test project, and only create it once the user agrees.

### Step 3: Build Validation

Build the solution from `e2e/dotnet/` to verify generated code compiles:

```bash
dotnet build
dotnet format <project>   # once per project changed, e.g. Bitwarden.Web and Bitwarden.Web.Tests
```

Format only the projects this run changed, so files outside them aren't reformatted.

If the build fails, analyze errors and fix issues before reporting. Then run the test (for an extended test, filter by that test's own `[Description]` ID, not the new case ID) with `dotnet test Bitwarden.{Platform}.Tests --filter "Description=<testmo-id>"` from `e2e/dotnet/`. Running needs a configured environment and Seeder settings (see `e2e/dotnet/.claude/references/configuration-decision-rule.md`). If they aren't set up, say the test wasn't run instead of reporting it as passing. Confirm the output shows the test ran (e.g. `Total tests: 1`). If no test matched the filter, report it as not run, never as passed.

## Failing Tests

Never edit a test to make failing product code pass. Changing an assertion, expected value, or wait, or removing a check, needs a stated reason that the test itself is wrong. Without one, report the failure as a possible product bug.

## Task Management

Use `TaskCreate`/`TaskUpdate` to track execution progress:

1. Create/update page objects (if needed)
2. Add Seeder/API wrappers (if needed)
3. Write the test (extend, add, or create per the plan)
4. Build and validate compilation
5. Run the new test and record the result

## Error Handling

- If no plan exists in conversation, tell user to run `/e2e-dotnet-automate-plan` first
- If plan is stale (files changed since planning), re-verify it. If the target class, Action, page object status, or wrappers no longer hold, stop and confirm the change with the user via `AskUserQuestion` before continuing
- If page object creation fails, report error and suggest manual review
- If build fails, analyze errors, attempt fix, report results

## Output

Provide user with:

1. **Summary**: What was created/updated based on the plan
2. **Files Changed**: List of files created or modified with paths
3. **Test Location**: File path and line number of the new or extended test method
4. **Build Result**: Compilation pass/fail status
5. **Run Result**: Passed, failed, or not run, with the reason when failed or not run
6. **Possible Product Bugs**: Failures left unfixed because the test still matches intended behavior (or "None")
7. **Recommendations**: Next steps (add to CI, etc.)
