---
name: e2e-dotnet-automate-plan
description: "Use when the user wants to automate a Gherkin or Testmo scenario as a new .NET end-to-end test, e.g. 'automate Testmo case 20900' or 'plan an e2e/dotnet test for this Gherkin'. Plans before any code is written. Identifies platform, finds existing test classes, assesses which page objects and elements exist. Outputs a structured plan for user review before code generation. Applies only to the .NET suite in `e2e/dotnet/`. Playwright tests in `e2e/playwright/` use `writing-end-to-end-tests` instead."
category: automation
allowed-tools: [Read, Glob, Grep, AskUserQuestion, TaskCreate, TaskUpdate, TaskList, TaskGet]
user-invocable: true
---

## Purpose

Read-only planning phase for test automation. Analyzes a Gherkin scenario, identifies the target platform and feature area, searches for existing test classes and page objects, and produces a structured plan for user review, **without writing any code**.

After reviewing the plan, the user runs `/e2e-dotnet-automate-execute` to generate the actual code.

## Required Arguments

Collect these arguments if not provided:

### 1. Gherkin Test Case (REQUIRED)

A Gherkin-style test scenario in Given/When/Then format:

```gherkin
Given I am logged in as a free user
When I navigate to the vault
And I click the "Add Item" button
And I enter "Test Login" as the item name
And I click Save
Then I should see "Test Login" in the vault
```

### 2. Test Case ID (REQUIRED)

Testmo test case identifier (numeric string). **Example**: `"20900"`

### 3. Team Category (REQUIRED)

Team owning the test. Read the valid values from `e2e/dotnet/Bitwarden.Core/Enums/ConfigurationEnums/Team.cs`. That enum is the only source of truth, so use its member names verbatim (several carry a `Team_` prefix that must not be dropped).

**If not provided by user**: the enum holds more members than the 2-4 options `AskUserQuestion` allows, so ask sequential single-select questions until every enum member has been offered. Never drop a member to fit the cap. Add another question instead.

### 4. Test Category (REQUIRED)

Valid values:

- `Smoke` - Critical path tests
- `Regression` - Full regression suite tests

**If not provided by user**: Present both categories as a single-select question using `AskUserQuestion` tool. Each test gets exactly one of `Smoke` or `Regression`.

### 5. Additional Coverage IDs (OPTIONAL)

Additional Testmo test case IDs for `[Covers("12345", "67890")]` attribute.

### 6. Capabilities (OPTIONAL)

The target capabilities a test requires, mapped to `[RequiresCapability(...)]` (e.g. a cloud-only Provider portal test gets `[RequiresCapability(InstallType.Cloud)]`). **Most tests run on every target and need no gate.** Add one only when the Gherkin implies the test genuinely depends on a capability. The enum files in `e2e/dotnet/Bitwarden.Core/Enums/ConfigurationEnums/Capabilities/` are the only source of truth for valid values: `InstallType.cs`, `Region.cs`, `Edition.cs`, and `ExternalDependency.cs`.

**If a gate is needed and the user hasn't specified one**, ask only the question(s) the test scenario implicates (not all four, and each stays within the 2-4 option cap):

- **Install type**: single-select, both `InstallType` members + "None".
- **Region**: single-select, `Region` members + "None".
- **Edition**: single-select, both `Edition` members + "None".
- **External dependency**: multi-select, `ExternalDependency` members (select those that apply, or none).

Combine the non-"None" selections into `[RequiresCapability(...)]` attributes. Default to **no gate** when nothing is required. (The single-select axes above are single-valued per target. `ExternalDependency` stacks. Full capability model in `e2e/dotnet/.claude/skills/e2e-dotnet-test-writing/references/test-examples.md`.) Place each gate at the **class level** (on the fixture) when every test in the class needs it, otherwise at the **method level**. When adding to an **existing** class, use the method level unless every test already in the fixture requires the same capability. Never add a class-level gate that would newly ignore existing tests.

### 7. Additional Context (OPTIONAL)

Any additional context the user provides.

## Workflow

### Step 0: Collect Required Arguments

**BEFORE starting any work**, check that this session was started from `e2e/dotnet/`. `/e2e-dotnet-automate-execute` reads this plan from the same conversation and only runs in a session started there, so if this session started at the repo root, tell the user to restart Claude from `e2e/dotnet/` and plan there. Then verify ALL required arguments are provided:

1. **Gherkin Test Case** - If missing, read the case steps for the Test Case ID with Testmo tooling when available (e.g. the `bitwarden-testmo-tools` plugin), otherwise ask the user to paste them. Never guess the steps from the case title (rule 10)
2. **Test Case ID** - If missing, ask user for Testmo test case ID
3. **Team Category** - If missing, ask sequential single-select questions (max 4 options each) until every member of the `Team` enum has been offered, as specified in section 3
4. **Test Category** - If missing, use `AskUserQuestion` with single-select showing Smoke/Regression

**Do not proceed to Step 1 until all required arguments are collected.**

**Capabilities (optional, non-blocking):** never block on this. Ask about a capability gate **only if** the Gherkin implies self-host or cloud-only behavior, a specific region, an edition difference (commercial vs FedRAMP/gov), SSO, or billing. Otherwise proceed with no gate (see section 6).

### Step 1: Analyze Gherkin & Identify Platform

Parse the Gherkin scenario to determine:

- **Platform**: Web, Desktop, Extension, or CLI
- **Required Pages**: Which page objects need to exist or be updated
- **Test Scope**: Feature area and existing test class affinity

See `e2e/dotnet/.claude/references/platform-scope.md` for platform detection keywords and project mappings.

### Step 2: Search for Existing Test Class

**CRITICAL**: Before proposing a new test class, search for existing ones:

1. **Identify Feature Area**: From Gherkin scenario (e.g., "Vault", "Settings", "Authentication")
2. **Search Test Classes**: Use Glob to find `**/Bitwarden.{Platform}.Tests/**/*.cs`. `{Platform}` is the project suffix: `Web`, `Extension`, `Desktop`, or `CommandLine` for CLI. So `Bitwarden.{Platform}` is e.g. `Bitwarden.Desktop` and `Bitwarden.{Platform}.Tests` is `Bitwarden.Desktop.Tests`. CLI has no page objects.
3. **Read Candidates**: Read test classes that match the feature area
4. **Check Affinity**: Look for tests with similar:
   - Team attribute `[Team(Team.{TeamName})]`
   - Capability gates `[RequiresCapability(...)]` on the class **or any base fixture it inherits** (follow the `: BaseType` chain, the attribute is `Inherited`)
   - Feature scope (same page objects, same workflow area)
   - Seeded tier: the candidate's tier folder, namespace and class-level `[Category]` match the lowest tier this test seeds (rule 02, Core Principle 8)

**Decision Logic**:

- **Extend an existing test** if: a test already runs the same flow. Add the new Then/And assertions to it and add this Test Case ID to its `[Covers(...)]` (rule 10).
- **Add to existing class** if: Similar team, compatible capability gates (including both ungated), same feature area
- **Add to existing class with a method-level gate** if: the class is ungated and only the new test needs a capability
- **Create a new class** if: No matching test class found, the feature area is distinct, **or** the candidate's class-level gate doesn't fit the new test (see `e2e/dotnet/.claude/skills/e2e-dotnet-test-writing/references/test-examples.md`).

### Step 3: Assess Page Objects

For CLI, which has no page objects, assess the `bw` command extensions in `Bitwarden.CommandLine/Extensions/CommandExtensions/` instead: list each command the Gherkin uses and mark it **Exists** or **Missing**.

1. List each page or component the Gherkin steps touch.
2. Search `**/Bitwarden.{Platform}/PageObjects/**/*.cs` for each one, and read the matches to see which elements and methods already exist.
3. Mark each as **Exists**, **Needs elements** (name the missing elements), or **Missing**. Don't guess selectors here. `e2e-dotnet-page-object-maintenance` finds them during execution.

### Step 4: Plan Test Data

For every platform, including CLI, plan the `// Arrange` data per `e2e/dotnet/.claude/rules/e2e-dotnet-07-test-data-setup.md`: the tier, the `Seeded*` helpers to reuse, and any Seeder scene or API controller wrapper that's missing and needs adding.

### Step 5: Write the Plan

Fill in every section of the Output Format below from Steps 0 to 4, then stop. Don't write code. The user reviews the plan and runs `/e2e-dotnet-automate-execute`.

## Task Management

Use `TaskCreate`/`TaskUpdate` to track analysis progress:

1. Collect required arguments
2. Analyze Gherkin and identify platform
3. Search for existing test classes and page objects
4. Plan test data
5. Generate automation plan

## Error Handling

- If platform cannot be determined, ask user to specify
- If existing test class is ambiguous, present candidates and ask user which to use
- If required arguments are missing, prompt user

## Output Format

### Automation Plan

#### Collected Arguments

| Argument         | Value           |
| ---------------- | --------------- |
| **Gherkin**      | (full scenario) |
| **Capabilities** | (if any)        |
| **Test Case ID** | 45678           |
| **Team**         | Vault           |
| **Category**     | Regression      |
| **Coverage IDs** | (if any)        |

#### Platform Detection

- **Platform**: Web
- **Detection Reason**: Keyword "web vault" maps to Web (per `platform-scope.md`)

#### Test Class Decision

- **Action**: Extend existing test / Add to existing class / Create new class
- **Target File**: `e2e/dotnet/Bitwarden.Web.Tests/FreeAccount/SettingsTests.cs`
- **Reason**: Matches team (Vault), seeded tier (Free), and feature area
- **Existing Tests in Class**: (list 2-3 test names for context)

#### Page Object Assessment

For CLI, list the command extensions instead (each **Exists** or **Missing**).

| Page Object      | Status  | Details                              |
| ---------------- | ------- | ------------------------------------ |
| `SettingsPage`   | Exists  | Has VaultTimeout elements            |
| `VaultPage`      | Exists  | No changes needed                    |
| `NewFeaturePage` | Missing | Needs creation with X, Y, Z elements |

#### Test Data Setup

- **Tier**: Seeder / API / UI (per rule 07)
- **Reuse**: `Seeded*` helpers and Add* methods the test calls
- **Wrappers to add**: missing Seeder scenes or API controller methods (or "None")

#### Proposed Test Method

- **Name**: `User_can_set_Vault_Timeout_to_15_minutes` (when extending, the existing test method and its Testmo ID; this case goes in its `[Covers(...)]`)
- **Pattern**: Login, Navigate, Interact, Assert
- **Attributes**: `[Description("45678")]`, `[Category("Regression")]`, `[Team(Team.Vault)]` (+ `[RequiresCapability(...)]` if gated, state class- or method-level)

### Next Steps

Review the plan above. You can:

- **Accept as-is**: Run `/e2e-dotnet-automate-execute` in this session to generate the code
- **Modify**: Tell me what to change (different test class, different name, etc.) and I'll update the plan
- **Cancel**: No code will be written

```
/e2e-dotnet-automate-execute
```
