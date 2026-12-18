---
paths:
  - "e2e/dotnet/**/Bitwarden.Web*/**/*.cs"
  - "e2e/dotnet/**/Bitwarden.Extension*/**/*.cs"
  - "e2e/dotnet/**/Bitwarden.Desktop*/**/*.cs"
---

# Wait Rules

- Wrap one-time reads of async data (`RowExists`, `.Value`, `.Text`, `GetComponent`) in `Wait.Until`. Wait for every value asserted, not just the first.
- `Desktop.Wait.Until` only ignores Selenium exceptions. Calls inside must return null on "not yet", not throw.
- No navigation, clicks, or other actions inside `Wait.Until`.
- No `Task.Delay(...).Wait()` or hand-rolled polling loops.
- Check toasts right after the triggering click, before page-load waits.
- Confirm navigation with an element unique to the destination page, not `Browser.Url`.
- Email OTP lookups poll until the code differs from the previous one.
