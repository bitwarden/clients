---
paths: ["e2e/dotnet/**/*.cs"]
---

# Code Style Rules

C# conventions for the .NET end-to-end suite.

## Language Features

- C# 12+ features, nullable reference types enabled
- `var` for obvious types, explicit types when clarifying intent
- Expression-bodied members for single-line properties/methods

## Naming Conventions

- **PascalCase**: Public members, classes, methods, properties
- **camelCase**: Private fields, local variables, parameters
- **\_underscore**: Private backing fields (e.g., `_browser`)

## Method Signatures

- Explicit return types for public methods
- Use `async Task` for async methods, not `async void`
- Prefer method chaining with fluent returns

## Method Naming

- Names describe user intent (`AttemptToGoToVault`, `SubmitNewLoginItem`), not implementation mechanics
- Test/helper method names should mirror page-object method names for grep-ability
- Follow object calisthenics for method size and shape:
  - **One level of indentation per method**: nested conditionals or loops are a signal to extract
  - **Small methods**: aim for a handful of lines; if a method tells a story in chapters, the chapters are separate methods
  - **Intention-revealing names**: extracted methods/properties (e.g., `FirstPendingRequest`) should read like a description of behavior, not a description of mechanics
  - **No abbreviations** in method or variable names
  - **Wrap repeated element chains** as first-class properties on the page object rather than inlining them in tests

## Shared Code and Dead Code

- A change to a shared page object, component, or service must work for every caller. List the callers in the review.
- Apply a fix to every sibling method it affects, and migrate existing private copies when extracting a helper.
- Remove unused members, commented-out code, and wrappers that only forward one call, but only when the branch's own changes caused them. Leave pre-existing dead code alone.
