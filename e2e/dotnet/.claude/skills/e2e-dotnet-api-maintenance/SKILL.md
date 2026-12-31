---
name: e2e-dotnet-api-maintenance
description: "Use when adding, updating, or removing client wrappers in `e2e/dotnet/Bitwarden.API` or `Bitwarden.API.Admin`: seeder scenes, seeder queries, Seeded* factory/Add* methods, API controllers, and their request/response models. Use when a .NET end-to-end test needs server state or an endpoint the server supports but the suite does not wrap yet. Applies only to the .NET suite in `e2e/dotnet/`. Playwright tests in `e2e/playwright/` use `writing-end-to-end-tests` instead."
allowed-tools:
  - Read
  - Glob
  - Grep
  - Edit(**/Bitwarden.API/**/*.cs)
  - Edit(**/Bitwarden.API.Admin/**/*.cs)
  - Bash(dotnet build)
  - Bash(dotnet format Bitwarden.API)
  - Bash(dotnet format Bitwarden.API.Admin)
user-invocable: false
---

# API Maintenance

Writes under `e2e/dotnet/Bitwarden.API/` and `e2e/dotnet/Bitwarden.API.Admin/` only. When adding a wrapper, search first per `e2e/dotnet/.claude/rules/e2e-dotnet-03-search-first.md` and confirm it's missing. When updating or removing one, find the existing wrapper and its callers. Every wrapper mirrors server source in the `server` repo cloned next to `clients` (e.g. `../server` from the clients repo root) (`util/Seeder/` for scenes and queries, `src/Api/` and `src/Identity/` for controllers and models, `src/Admin/` for `Bitwarden.API.Admin`): read it first, never guess request or response shapes. If a new wrapper has no matching server scene, query, or endpoint, stop and report it. When the server removed a scene, query, or endpoint, delete its wrapper and any models left unused. Don't edit test projects from this skill. List the remaining callers from the build errors and hand them to `e2e-dotnet-test-writing`, or report them.

## Seeder

- Scene class name and `Template` match the server scene class name exactly (`Template = nameof(UserFolderScene)`). Request and result properties match the server scene's request and result.
- Return `MangleMap.WithRequest(Request)` so callers can recover mangled names.
- Build the scene, then return a `Seeded*` handle with ids from `scene.Result` and names from `scene.Mangle(x => x.Name)`. Put the method on the handle that owns the entity (`SeededAccount`, `SeededOrganization`, `SeededProvider`) or its seeder collaborator (`UserCipherSeeder`, `OrganizationCipherSeeder`), following where siblings live.

## Controllers

- Use the same base class as sibling controllers in that folder. Most derive from `PrivateController` and use its `Get`/`Post`/`Put`/`Patch`/`Delete` helpers with expression-bodied methods.
- Add a method to the existing controller for that server controller before creating a new class. Match the server route and HTTP method exactly.
- Return `RestResponse` or `RestResponse<T>`. Callers assert on status. The wrapper does not.
- Create REST clients through `HttpClientFactory` (direct `new RestClient()` is blocked by RS0030).

## Done When

`dotnet build` in `e2e/dotnet/`, plus `dotnet format` for each of `Bitwarden.API` and `Bitwarden.API.Admin` this run changed, succeed, or, after a removal or breaking update, the only build errors are in the test-project callers listed for hand-off. Report each wrapper added, changed, or removed with its file path.
