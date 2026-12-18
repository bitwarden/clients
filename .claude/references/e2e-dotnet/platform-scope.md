# Platform Scope Reference

Canonical platform-to-project mappings for the .NET end-to-end suite. Projects live under `e2e/dotnet/`. In globs, `{Platform}` is the project name: Web is `Bitwarden.Web`, Extension is `Bitwarden.Extension`, Desktop is `Bitwarden.Desktop`, CLI is `Bitwarden.CommandLine`. Tests go in `Bitwarden.{Platform}.Tests/` (e.g. `Bitwarden.Desktop.Tests/`) and page objects in `Bitwarden.{Platform}/PageObjects/`. CLI has no page objects.

## Test Projects & Page Objects

| Platform      | Tests                         | Page Objects          |
| ------------- | ----------------------------- | --------------------- |
| **Web**       | `Bitwarden.Web.Tests`         | `Bitwarden.Web`       |
| **Desktop**   | `Bitwarden.Desktop.Tests`     | `Bitwarden.Desktop`   |
| **Extension** | `Bitwarden.Extension.Tests`   | `Bitwarden.Extension` |
| **CLI**       | `Bitwarden.CommandLine.Tests` | None (see below)      |

CLI has no page objects. Tests call `bw` through command extensions in `Bitwarden.CommandLine/Extensions/CommandExtensions/` (e.g. `_baseCommand.CreateItemAsync(item)`).

Test data comes from the Seeder wrappers in `Bitwarden.API` (see `.claude/rules/e2e-dotnet-07-test-data-setup.md`).

## Client Source

| Platform      | App source     |
| ------------- | -------------- |
| **Web**       | `apps/web`     |
| **Desktop**   | `apps/desktop` |
| **Extension** | `apps/browser` |
| **CLI**       | `apps/cli`     |

Server-side Seeder scenes and queries live in `util/Seeder/` of the `server` repo cloned next to `clients` (e.g. `../server` from the clients repo root).

## Navigation Patterns by Platform

| Platform      | Infrastructure Class | Navigate to URL                                              | Get Current Page                                             |
| ------------- | -------------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| **Web**       | `Browser`            | `Browser.GoToPage<TPage>()` navigates to URL, returns `Page` | `Browser.GetPage<TPage>()` wraps current page, no navigation |
| **Extension** | `Browser`            | `Browser.GoToPage<TPage>()` navigates to URL, returns `Page` | `Browser.GetPage<TPage>()` wraps current page, no navigation |
| **Desktop**   | `DesktopApplication` | N/A (single-window app)                                      | `Desktop.GetPage<TPage>()` wraps current page                |

**Key distinction**: `GoToPage<T>()` drives the browser to a URL and returns the page object. `GetPage<T>()` wraps the already-visible page without navigation. Desktop tests reach the app through the `Desktop` field (a `DesktopApplication`) on the Desktop `TestBase`.

## Selector Strategies by Platform

| Platform          | Priority Order                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Web/Extension** | `[data-testid]` > `[formcontrolname]` > `By.Id()` > `By.CssSelector()` > `By.XPath()` (text XPath last, breaks with i18n) |
| **Desktop**       | Same as Web                                                                                                               |

The suite now lives in `clients`, so prefer adding a `data-testid` to the app template in the same change over a fragile selector. The Playwright skill (`writing-end-to-end-tests`) also adds a `data-testid` to the component template when it needs one.

## Platform Detection Keywords

Check extension terms first, so "browser extension" doesn't match Web.

- "browser extension", "extension", "popup" -> Extension
- "web vault" -> Web
- "desktop application" -> Desktop
- "command line", "CLI" -> CLI

## Auto-Detection Sources

Detect platform from:

1. File path (`.Web.Tests`, `.Desktop.Tests`, etc.)
2. User context or scenario keywords
3. Existing files in target directory
