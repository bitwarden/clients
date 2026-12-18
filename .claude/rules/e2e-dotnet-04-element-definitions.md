---
paths: ["e2e/dotnet/**/Bitwarden.*/PageObjects/**/*.cs"]
---

# Element Definition Rules

## Property Pattern (CORRECT)

Elements must be expression-bodied properties for lazy evaluation:

```csharp
// Correct - evaluated each access, handles dynamic DOM
public Button SaveButton => Browser.GetElement<Button>(By.Id("save"));
```

## Field Pattern (INCORRECT)

Never use field initialization for elements:

```csharp
// Incorrect - evaluated once at construction, will break on DOM changes
public Button SaveButton = Browser.GetElement<Button>(By.Id("save"));
```

## Why This Matters

- Properties re-query the DOM each access
- Fields cache stale element references
- Stale references cause test failures after page updates

## Page Object Design

- Waits and locators belong in page objects. Tests chain on the page a method returns.
- `GetElement` already waits. A discard read like `_ = page.Heading;` adds nothing.
- Toggle methods check the starting state. Prefer `SetX(bool)` over `EnableX`/`DisableX`.
- No feature-flag branching in page objects. Target the flag's end state.
- `//*[contains(normalize-space(.), '...')]` matches every ancestor. Target the text element, scoped to its container.
- Use locators unique to the page.
