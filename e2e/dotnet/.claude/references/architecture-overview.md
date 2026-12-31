# Architecture Overview

Key abstractions and directory conventions for the .NET end-to-end suite. Paths are relative to `e2e/dotnet/`.

## Project Structure

See "Project Structure" in `e2e/dotnet/CLAUDE.md` for the projects and what `{Platform}` means.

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
