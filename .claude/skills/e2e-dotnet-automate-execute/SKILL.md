---
name: e2e-dotnet-automate-execute
description: "Executes the test automation plan from /e2e-dotnet-automate-plan. Creates page objects and generates test code in the .NET end-to-end suite. Applies only to `e2e/dotnet/`. Playwright tests in `e2e/playwright/` use `writing-end-to-end-tests` instead."
category: automation
allowed-tools:
  [
    Read,
    Write,
    Edit,
    Glob,
    Grep,
    Bash,
    Skill,
    Task,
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

- Collected arguments (Gherkin, optional capabilities, test case ID, team, category)
- Platform detection result
- Test class decision (existing file path or new class details)
- Page object assessment (which exist, which need creation)
- Proposed test method name and attributes

**If no plan is found**: Inform the user and suggest running `/e2e-dotnet-automate-plan` first.

### Step 1: Create/Update Page Objects (if needed)

Invoke `e2e-dotnet-page-object-maintenance` skill (auto-detects platform) only if the plan identifies missing page objects.

**Before creating**: Search `e2e/dotnet/Bitwarden.{Platform}/PageObjects/**/*.cs` for existing page objects (verify plan assessment is still accurate). `{Platform}` is the project name: Web is `Bitwarden.Web`, Extension is `Bitwarden.Extension`, Desktop is `Bitwarden.Desktop`, CLI is `Bitwarden.CommandLine`. CLI has no page objects. Skip this step for CLI.

### Step 2: Add Test Method to Class

Invoke `e2e-dotnet-test-writing` skill (auto-detects platform) with:

- Gherkin scenario from the plan
- Target test class path (existing or new, as decided in the plan)
- Test case ID, team, category, coverage IDs from the plan
- Optional capabilities. Have e2e-dotnet-test-writing emit one `[RequiresCapability(...)]` per capability the plan lists, treating a plan Capabilities row of "None" or empty as no attribute, per `.claude/skills/e2e-dotnet-test-writing/references/test-examples.md`
- Proposed test method name from the plan
- Clear instruction: "Add test method" or "Create new test class"

**Before adding to an existing class, check its class-level `[RequiresCapability(...)]`** and create a new class instead if it doesn't fit the new test (see `.claude/skills/e2e-dotnet-test-writing/references/test-examples.md`). Derive the new class name and path from the sibling classes in the same test project, and state in the final summary that the plan's test-class decision was superseded and why.

### Step 3: Build Validation

Build the solution from `e2e/dotnet/` to verify generated code compiles:

```bash
dotnet build
```

If the build fails, analyze errors and fix issues before reporting.

## Failing Tests

Never edit a test to make failing product code pass. Changing an assertion, expected value, or wait, or removing a check, needs a stated reason that the test itself is wrong. Without one, report the failure as a possible product bug.

## Task Management

Use `TaskCreate`/`TaskUpdate` to track execution progress:

1. Create/update page objects (if needed)
2. Add test method to test class
3. Build and validate compilation

## Error Handling

- If no plan exists in conversation, tell user to run `/e2e-dotnet-automate-plan` first
- If plan is stale (files changed since planning), re-verify and adapt
- If page object creation fails, report error and suggest manual review
- If build fails, analyze errors, attempt fix, report results

## Output

Provide user with:

1. **Summary**: What was created/updated based on the plan
2. **Files Changed**: List of files created or modified with paths
3. **Test Location**: File path and line number of new test method
4. **Build Result**: Compilation pass/fail status
5. **Recommendations**: Next steps (run test locally, add to CI, etc.)
