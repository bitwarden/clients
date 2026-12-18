---
paths: ["e2e/dotnet/**"]
---

# Comment Rules

Comments are fine, in both test and non-test code, when they add information the code can't convey on its own. What's not fine: paragraphs of prose explaining what well-named code already says. Let naming and structure carry the description; reach for a comment when meaning genuinely escapes the code.

## When to Comment

- Non-obvious external constraints (upstream bug, vendor quirk, browser-specific behavior). Link the ticket
- Subtle invariants or ordering requirements the type system can't express
- A short note on _why_ an unusual choice was made when the reason isn't obvious from context

Keep them short. A single line is almost always enough; if you're writing a paragraph, consider whether the code itself should be clearer.

## When NOT to Comment

Never comment:

- Self-explanatory code (`// Create directory` before `Directory.CreateDirectory()`)
- Method/variable names that already describe intent
- Section markers that add no information, except AAA markers in tests (see AAA Pattern)
- Code that follows obvious patterns

## Good vs Bad Examples

### ❌ Bad - Redundant

```csharp
// Create directory if it doesn't exist
if (!Directory.Exists(path))
    Directory.CreateDirectory(path);
```

### ✅ Good - Explains context

```csharp
// Output folder may not exist when test runs in parallel on fresh CI agent
if (!Directory.Exists(path))
    Directory.CreateDirectory(path);
```

## AAA Pattern

Every test uses AAA markers, including short tests:

```csharp
// Arrange
// Act
// Assert
```
