---
paths:
  - "**/Bitwarden.Web*/**/*.cs"
  - "**/Bitwarden.Extension*/**/*.cs"
  - "**/Bitwarden.Desktop*/**/*.cs"
---

# Wait Rules

- Don't assert on a one-time read of async data (`RowExists`, `.Value`, `.Text`, `GetComponent`). Assert with a polling constraint, e.g. `Assert.That(() => page.Table.RowExists(name), Is.True.After(10000, 250))`, for every value asserted.
- Use `Wait.Until` to wait for a state before acting. It returns `true` or throws, so asserting on its result can't fail (rule 08).
- `Desktop.Wait.Until` only ignores Selenium exceptions. Calls inside must return null on "not yet", not throw.
- No navigation, clicks, or other actions inside `Wait.Until`.
- No `Task.Delay(...).Wait()` or hand-rolled polling loops.
- Check toasts right after the triggering click, before page-load waits.
- Confirm navigation with an element unique to the destination page, not `Browser.Url`.
- Email OTP lookups poll until the code differs from the previous one.
