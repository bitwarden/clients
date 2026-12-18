---
paths: ["e2e/dotnet/**/Bitwarden.*.Tests/**/*.cs"]
---

# Testmo Alignment Rules

The Testmo case in `[Description]` is the spec.

Read the case steps through Testmo tooling when available, otherwise ask the author. Don't guess them.

- Every Then/And step has an assertion. A step that can't be automated means updating the Testmo case, not a code comment.
- No steps or assertions beyond the case. Keep the case's order when order matters.
- Roles, `[Category]`, and the test name match the case. The name claims nothing the test doesn't check.
- A test repeating an existing flow folds its new check into that test with `[Covers("id")]`.
- The same case on several platforms uses the same setup, verification, and timeouts.
