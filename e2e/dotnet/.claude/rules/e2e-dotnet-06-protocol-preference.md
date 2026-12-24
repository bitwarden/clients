---
paths:
  - "**/Bitwarden.Web*/**/*.cs"
  - "**/Bitwarden.Extension*/**/*.cs"
  - "**/Bitwarden.Desktop*/**/*.cs"
---

# Browser Protocol Preference Rule

Prefer **WebDriver BiDi** over **CDP** (Chrome DevTools Protocol) for: network interception, preload-script injection, trusted input, console/log capture, shadow-DOM access, browsing-context (tab/frame) tracking.

## Why

- BiDi is a W3C standard, cross-browser by design (Chrome, Edge, Firefox, with Safari engaged).
- CDP is Chromium-only and changes between Chrome major versions; Selenium is phasing it out.
- New CDP code diverges non-chromium-based functionality and is fragile across Chrome upgrades.

## How to apply

- **Entry point in tests**: `Browser.BiDi.<SubService>.<Method>()`. Services that exist today:
  - **Extension**: `Context`, `Input`, `ShadowDom`, `Script`, `WebExtension`
  - **Web**: `Prompt` only
  - **Desktop**: none
- If the project has no service for what you need, add one in `**/Bitwarden.{Platform}/Services/BiDi/`, following the Extension services, rather than reaching for CDP.
- **Before reaching for `GetDevToolsSession()` or `ExecuteCdpCommand(...)`**, look under `**/Bitwarden.{Platform}/Services/BiDi/` for an existing helper (`BiDiService.cs` is the coordinator). Extend the BiDi services rather than introducing CDP.
- **Selenium BiDi API reference**: https://github.com/SeleniumHQ/selenium/tree/trunk/dotnet/src/webdriver/BiDi. Use this for API shape questions.
