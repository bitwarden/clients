# Search First Rule

**MANDATORY**: Before writing ANY new code, follow this order:

## Priority Order

1. **Search** for existing patterns using Grep/Glob
2. **Reuse** exact patterns found in codebase
3. **Extend** existing patterns if needed
4. **Create** new code ONLY if nothing exists

## Common Searches

`{Platform}` is defined in `e2e/dotnet/.claude/references/platform-scope.md`.

```bash
# Find existing selectors/methods
Grep pattern: "YourSelectorText|YourMethodName"

# Find similar page objects
Glob pattern: "**/Bitwarden.{Platform}/PageObjects/**/*.cs"

# Find similar tests
Glob pattern: "**/Bitwarden.{Platform}.Tests/**/*Tests.cs"

# Check shared components first
Glob pattern: "**/Bitwarden.*/PageObjects/Shared/Components/*.cs"
```

## Check Before Creating

- Shared components: HeaderBar, Modal, Toast, Table, etc.
- Base class methods in Page, Component, TestBase
- Utility classes: FileGenerator, DirectoryHelper, RandomGenerator
