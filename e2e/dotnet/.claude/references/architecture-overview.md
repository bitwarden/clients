# Architecture Overview

Detailed project structure for the .NET end-to-end suite. Paths are relative to `e2e/dotnet/`.

## Project Structure

`{Platform}` is the project suffix: `Web`, `Extension`, `Desktop`, or `CommandLine` for CLI. So `Bitwarden.{Platform}` is e.g. `Bitwarden.Desktop` and `Bitwarden.{Platform}.Tests` is `Bitwarden.Desktop.Tests`. CLI has no page objects.

- **Platform Projects** (`Bitwarden.{Platform}/`): Page objects, components, services
- **Test Projects** (`Bitwarden.{Platform}.Tests/`): Test classes inheriting TestBase
- **Core Project** (`Bitwarden.Core/`): Shared utilities, base classes, enums, models
- **API Projects** (`Bitwarden.API/`, `Bitwarden.API.Admin/`): Seeder wrappers and API controllers for test data setup/cleanup

## Key Abstractions

### Browser

`Bitwarden.Web/Infrastructure/Browser.cs` wraps IWebDriver with:

- `Wait`: Explicit wait service
- `Navigate`: URL navigation
- `View`: Tab/window management
- `Storage`: Local/session storage
- `JavaScript`: JS execution

### TestBase Classes

**Web TestBase**: Creates Browser in SetUp, manages recording, logs errors, takes screenshots on failure.

## Directory Conventions

| Type         | Location                                              |
| ------------ | ----------------------------------------------------- |
| Page Objects | `Bitwarden.{Platform}/PageObjects/`                   |
| Components   | `Bitwarden.{Platform}/PageObjects/Shared/Components/` |
| Tests        | `Bitwarden.{Platform}.Tests/{Feature}/`               |
| Models       | `Bitwarden.Core/Models/`                              |
| Enums        | `Bitwarden.Core/Enums/`                               |
| Utilities    | `Bitwarden.Core/Utilities/`                           |
| Seeder       | `Bitwarden.API/Helpers/Seeder/`                       |

## Test Data Management

Tests seed their own `// Arrange` data per test: `e2e/dotnet/.claude/rules/e2e-dotnet-07-test-data-setup.md`.
