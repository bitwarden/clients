---
name: e2e-dotnet-maintain-execute
description: "Executes the maintenance plan from /e2e-dotnet-maintain-plan. Updates page objects, selectors, and tests in the .NET end-to-end suite based on the approved plan. Applies only to `e2e/dotnet/`. Playwright tests in `e2e/playwright/` use `writing-end-to-end-tests` instead."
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

Executes the maintenance plan produced by `/e2e-dotnet-maintain-plan`. Updates page objects, selectors, and test code to keep test automation synchronized with product changes.

**Prerequisite**: Run `/e2e-dotnet-maintain-plan` first to generate an approved plan. This command reads the plan from the current conversation context.

## Workflow

### Step 0: Verify Plan Exists

Check the conversation context for a completed `/e2e-dotnet-maintain-plan` output. The plan must include:

- PR summary (title, repository, platform, files changed)
- Impact analysis (UI, server, functional changes)
- Page objects affected (with file paths, change types, risk levels)
- CLI command extensions affected (CLI only, or "None")
- Tests affected (with file paths, test methods, Testmo IDs, and change details)
- Seeder/API Wrapper Changes (if any)
- Possible Product Bugs (if any)
- Coverage gaps (if any)

**If no plan is found**: Inform the user and suggest running `/e2e-dotnet-maintain-plan` first.

### Step 1: Update Seeder Wrappers (if needed)

Invoke `e2e-dotnet-api-maintenance` skill for each row in the plan's "Seeder/API Wrapper Changes" section. Do this first so updated tests can seed through the new wrappers, and so callers of a changed or removed wrapper are fixed in Step 3.

### Step 2: Update Page Objects (if needed)

For each row in the plan's "Page Objects Affected" section:

Invoke `e2e-dotnet-page-object-maintenance` skill (auto-detects platform) to:

- Update selectors for changed UI elements
- Add new elements for new UI components
- Remove elements for deleted UI components

**Before modifying**: Re-verify the page object still matches the plan's assessment (files may have changed).

For CLI, edit each row in the plan's "CLI Command Extensions Affected" section directly in `Bitwarden.CommandLine/Extensions/CommandExtensions/`. Page-object maintenance doesn't cover CLI, which has no page objects.

### Step 3: Update Tests (if needed)

For each row in the plan's "Tests Affected" section (test method and Testmo ID):

Invoke `e2e-dotnet-test-writing` skill (auto-detects platform) to:

- Update test logic where workflows changed
- Fix assertions for modified behaviors
- Fix callers of any wrapper changed or removed in Step 1, or page-object member renamed or removed in Step 2, and add those tests to the Step 5 run list

Never edit a test to make failing product code pass. Changing an assertion, expected value, or wait, or removing a check, needs a stated reason that the test itself is wrong (e.g. the PR intentionally changed the behavior). Without one, leave the test as is and report the failure as a possible product bug.

### Step 4: Build Validation

Build the solution from `e2e/dotnet/` to verify all changes compile successfully:

```bash
dotnet build
dotnet format <project>   # once per project changed, e.g. Bitwarden.Web and Bitwarden.Web.Tests
```

Format only the projects this run changed, so files outside them aren't reformatted.

If the build fails, analyze errors and fix them before running any tests.

### Step 5: Run the Affected Tests

Run each test the plan touched, including every test under the plan's Possible Product Bugs, with `dotnet test Bitwarden.{Platform}.Tests --filter "Description=<testmo-id>"` from `e2e/dotnet/`. Running needs a configured environment and Seeder settings (see `e2e/dotnet/.claude/references/configuration-decision-rule.md`). If they aren't set up, say the test wasn't run instead of reporting it as passing. Confirm the output shows the test ran (e.g. `Total tests: 1`). If no test matched the filter, report it as not run, never as passed. Before running, state the target environment and whether it includes the PR's build. If it doesn't, mark each affected test "not run: environment lacks PR". Diagnose and fix failures caused by changes made in Steps 1 to 3 before reporting. Report Possible Product Bugs as the plan's entries plus any new failure whose cause is product behavior, and mark each one confirmed (ran and failed), not reproduced (ran and passed), or not run.

## Task Management

Use `TaskCreate`/`TaskUpdate` to track execution progress:

1. Update Seeder wrappers (if needed)
2. Update page objects or CLI command extensions (if needed)
3. Update test methods (if needed)
4. Build and validate compilation
5. Run affected tests and record results

## Error Handling

- If no plan exists in conversation, tell user to run `/e2e-dotnet-maintain-plan` first
- If plan is stale (files changed since planning), re-verify and adapt
- If page object update fails, report error and suggest manual review
- If build fails, analyze errors, attempt fix, report results

## Output

**If no updates were needed**: Report that the plan was executed and no test automation changes were required, and still run and report the plan's Possible Product Bugs as in Step 5 (or "None").

**If updates were made**, provide:

1. **Summary**: PR impact scope, platform(s), changes applied
2. **Updates Made**: Page objects modified, selectors updated, tests changed, Seeder wrappers updated
3. **Possible Product Bugs**: Failures left unfixed because the test still matches intended behavior, plus any the plan predicted that were not reproduced or not run, each marked as in Step 5
4. **Files Changed**: List of files created or modified with paths
5. **Build Result**: Compilation pass/fail status
6. **Run Result**: Per Testmo ID, passed, failed, or not run, with the reason when failed or not run
7. **Recommendations**: Additional manual verification needed (only if genuinely necessary). List the plan's Coverage Gaps as candidates for `/e2e-dotnet-automate-plan`, which needs the Testmo case for each. This skill doesn't write new tests for them.
