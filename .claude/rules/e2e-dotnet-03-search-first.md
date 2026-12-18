---
paths: ["e2e/dotnet/**"]
---

# Search First Rule

**MANDATORY**: Before writing ANY new code, follow this order:

## Priority Order

1. **Search** for existing patterns using Grep/Glob
2. **Reuse** exact patterns found in codebase
3. **Extend** existing patterns if needed
4. **Create** new code ONLY if nothing exists

## Common Searches

`{Platform}` is the project suffix: `Web`, `Extension`, `Desktop`, or `CommandLine` for CLI. So `Bitwarden.{Platform}` is e.g. `Bitwarden.Desktop` and `Bitwarden.{Platform}.Tests` is `Bitwarden.Desktop.Tests`. CLI has no page objects.

```bash
# Find existing selectors/methods
Grep pattern: "YourSelectorText|YourMethodName"

# Find similar page objects
Glob pattern: "e2e/dotnet/Bitwarden.{Platform}/PageObjects/**/*.cs"

# Find similar tests
Glob pattern: "e2e/dotnet/Bitwarden.{Platform}.Tests/**/*Tests.cs"

# Check shared components first
Glob pattern: "e2e/dotnet/Bitwarden.*/PageObjects/Shared/Components/*.cs"
```

## Check Before Creating

- Shared components: HeaderBar, Modal, Toast, Table, etc.
- Base class methods in Page, Component, TestBase
- Utility classes: FileGenerator, DirectoryHelper, RandomGenerator
