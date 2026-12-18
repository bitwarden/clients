---
paths:
  - "e2e/dotnet/**/Bitwarden.*.Tests/**/*.cs"
  - "e2e/dotnet/**/Bitwarden.API/Helpers/Seeder/**/*.cs"
---

# Test Data Setup Rule

Applies to `// Arrange` server data (accounts, orgs, ciphers, policies). Logging in and navigating to the page under test are client state: do them through page objects on top of the seeded data. Driving the UI in `// Act` is the test, not a workaround.

Use the first tier that can produce the data:

1. **Seeder**
2. **API**
3. **UI** (last resort, marked with a TODO)

## Source of Truth

Read the code; do not rely on seeder method names from docs or memory. Client paths are relative to `e2e/dotnet/`. Server paths are in the `server` repo cloned next to `clients` (e.g. `../server` from the clients repo root).

| What                                                         | Where                                                     |
| ------------------------------------------------------------ | --------------------------------------------------------- |
| Client seeder (`Seeded*` factories, `Add*`, scenes, queries) | `Bitwarden.API/Helpers/Seeder/`                           |
| Server scenes and queries                                    | `util/Seeder/` in the `server` repo                       |
| Seeded login helpers (Web)                                   | `Bitwarden.Web.Tests/Extensions/SeededLoginExtensions.cs` |

Exemplars:

- Seeded org with members, collections, ciphers: `Bitwarden.Web.Tests/EnterpriseOrg/CollectionPermissions/ItemAccess/ViewItemsTests.cs`
- Seeded org plus API-applied policy: `Bitwarden.Web.Tests/EnterpriseOrg/Policies/AdminAccountRecovery.cs`

## Tier 1: Seeder

- Seed fresh data per test, in `[SetUp]` or the test body. Reuse what the class's `[SetUp]` already seeds.
- Use values from the returned handle (ids, `.Name`, credentials) instead of hardcoding them.
- Seeded data is cleaned up by play id. Do not add teardown deletes.
- If the server has a scene or query the client doesn't wrap yet, add the wrapper with the `e2e-dotnet-api-maintenance` skill.

- Seed data that tells outcomes apart: two items when deleting one, names that aren't prefixes of each other, no real domains (`RandomDomain()`).
- Don't add entitlements to shared fixture members.

Do not create or extend `*_DataSetup.cs` fixtures, `TestData/SetupData/*.json` imports, or shared accounts from `*Data` config sections. They remain only in suites not yet migrated.

## Tier 2: API

For state the seeder cannot produce (e.g. enabling a policy via `PolicyUpdateRequest`), call API controllers against seeded entities with their credentials. Add missing controller methods with the `e2e-dotnet-api-maintenance` skill.

## Tier 3: UI

Only when Tiers 1 and 2 cannot produce the state. Put this above the UI setup steps and tell the user a server seeder ticket is needed:

```csharp
// TODO: swap to seeder after https://bitwarden.atlassian.net/browse/<TICKET> is Done
```
