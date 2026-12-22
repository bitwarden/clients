---
paths:
  - "**/Bitwarden.*.Tests/**/*.cs"
---

# Test Design Rules

Principles for writing reliable, maintainable tests.

## Atomic Tests

- Each test verifies **ONE** specific behavior
- Tests must be independent, runnable in any order
- No test should depend on another test's side effects

A single behavior often needs several assertions to verify end-to-end (e.g. plan name + price + renewal date). Group them in one test. The atomic rule is about behavior, not assertion count.

## Required Attributes

Every test method MUST have:

- `[Description("123456")]` - Testmo test case ID (ask user if not provided)
- `[Category("Smoke")]` or `[Category("Regression")]` (ask user if not provided)
- `[Team(Team.{TeamName})]` (ask user if not provided)

## Test Naming

Use descriptive names explaining business scenarios:

- `Provider_Admin_can_Invite_Service_Users`
- `User_can_dismiss_the_AtRisk_passwords_notification`
- `Clicking_X_button_dismisses_notification`

## AAA Pattern

Structure tests with clear sections:

```csharp
// Arrange - setup preconditions
// Act - execute the action under test
// Assert - verify expected outcomes
```

## Class Layout

Group members by kind. Include only the groups the class needs:

- Fields and properties
- `[SetUp]` / `[TearDown]`
- `[Test]` methods
- Private helpers

Never put a helper between test methods.

## Element Presence Assertions

Use `Browser.IsPresent` / `Browser.IsAbsent` (or `Desktop.*` on Desktop) for element-state assertions. Don't use `Throws.Nothing` / `Throws.InstanceOf<NoSuchElementException>()` as a stand-in.

```csharp
// Preferred: confirm the new state first, then the absence (rule 08)
Assert.That(Browser.IsPresent(() => page.NewButton));
Assert.That(Browser.IsAbsent(() => page.OldButton), "Old button should be gone");

// Avoid
Assert.That(() => page.SaveButton, Throws.Nothing);
Assert.That(() => page.OldButton, Throws.InstanceOf<NoSuchElementException>());
```

`Throws.*` is still correct when asserting actual exception behavior (e.g., a helper that should time out).

## Assertion Structure

No assertions in Arrange or Act. Check everything in one `Assert.Multiple` at the end, so one failure doesn't hide the rest. Values that are already settled can be captured into locals first. Async values are asserted with a polling constraint inside the `Assert.Multiple` (rule 09), not read once into a local.

Two exceptions: transient UI such as toasts is checked right after the triggering action (rule 09), and waits that confirm the starting state before the action are fine (rule 08, item 4).

## Test Shape and Placement

- Tests that differ only by parameters become one parameterized test. Use `[TestCase]` by default. Switch to `[TestCaseSource]` when the `[TestCase]` attributes become hard to read: long argument lists, many cases, or values that can't be attribute constants.
- No loops in test methods.
- Expected UI strings are en-US ("organization", not "organisation").
- The folder, namespace, and `[Category]` match the tier the test seeds. No temporary debug `[Category]` tags.
- NUnit skips `[TearDown]` when `[SetUp]` throws. Provision external resources (Okta) last in `[SetUp]`, and start the `try/finally` that restores app state on the line right after the change.
