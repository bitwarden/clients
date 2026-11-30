# Vault Routing

This folder holds the vault's route helpers, in two groups:

- **Scope routing** — which vault a URL shows, and which `:vaultId` URLs are valid:
  [`vault-scope.guard.ts`](./vault-scope.guard.ts),
  [`organization-vault.guard.ts`](./organization-vault.guard.ts),
  [`route-vault-scope.ts`](./route-vault-scope.ts),
  [`scoped-collection.ts`](./scoped-collection.ts), and
  [`import-return.ts`](./import-return.ts).
- **Filter state** — the subject of this document: how the vault's filters reach the URL, how
  they come back on the next visit, and how URLs written before the filters moved into a namespace
  are rewritten.

## The URL is the filter state

`bit-table-v2` mirrors its filter state to the query string when it receives a `queryParam`
namespace, and the vault table passes `VAULT_FILTER_NAMESPACE` (`"vault"`). Each chip change and
each sort change therefore starts a navigation, and the URL looks like this:

```
/vault?vault.type=1&vault.folder=f-1&vault.sort=name&vault.direction=asc
```

No service holds a second copy of this state. The URL is the source of truth, which is what makes a
filtered vault shareable and deep-linkable. Every file here reads the URL.

## Scopes

A **scope** is one vault a page shows, and the key its filters are stored under.
[`../models/vault-scope.ts`](../models/vault-scope.ts) defines it, and the side nav and
`vaultScopeGuard` share it: All items, the individual vault, an organization, Trash, or the Archive
— and, for an organization, the shared folder the page has narrowed to.

`scopeKey()` flattens a scope to its storage key. An organization keys by its guid and every other
scope by its `VaultScopeType` name, so the two cannot collide. A shared folder keys apart from the
organization vault above it, because the two show different rows.

## The filter memory

`bit-table-v2` remembers its own state. The vault table sets `stateKey="vaultItems"` and binds
`stateScope` to the `scopeKey()` of the vault in view, so each scope records the filters, search,
and sort it was last viewed with, and restores them on the next visit. The table owns the rules —
see the table's docs — and the vault adds nothing to them:

- A URL that states any filter under the `vault` namespace shows exactly those, so a shared link
  and a back/forward entry read as written. A bare vault URL restores the remembered state and
  writes it to the URL in place.
- **Clear all** empties every chip, the table records the empty state, and there is nothing to
  restore.
- The memory is per user, on disk, and survives a lock. It clears on logout.

The web vault and the desktop vault remount the table per scope (`*vaultRemountOn`), so a scope
change restores that scope's state the same way a fresh visit would.

## Legacy URLs

Vault filters used to live in un-namespaced params (`?type=login&folderId=…&vaultId=…`), and
bookmarks, emails, and links from other clients still carry that form.
[`vault-filter-legacy-redirect.guard.ts`](./vault-filter-legacy-redirect.guard.ts) rewrites them and
redirects when `FeatureFlag.VFO1Foundation` is on:

```
?type=login&folderId=abc     →    ?vault.type=1&vault.folder=abc
```

The guard passes through params it does not own (`cipherId`, `action`, …). It leaves a `type` it
cannot translate — `trash`, `archive` — in place, so the legacy filter can still apply it.

This guard checks the flag itself, unlike `vaultFilterRestoreGuard`. Desktop registers it on a plain
`/vault` route rather than a `featureFlaggedRoute`, and the web vault registers it on the unflagged
route as well as the flagged one, so no route decides the flag for it.

## Files

| File                                                                               | Responsibility                                              |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [`vault-filter-legacy-redirect.guard.ts`](./vault-filter-legacy-redirect.guard.ts) | Rewrites pre-namespace URLs                                 |
| [`vault-scope.guard.ts`](./vault-scope.guard.ts)                                   | Rejects a `:vaultId` that names no vault the user can reach |
| [`organization-vault.guard.ts`](./organization-vault.guard.ts)                     | Narrows the `:vaultId` routes to organization vaults        |
| [`scoped-collection.ts`](./scoped-collection.ts)                                   | Reads the collection segment a vault route names            |
| [`exact-path.ts`](./exact-path.ts)                                                 | `IsActiveMatchOptions` for an exact vault nav link match    |
| [`import-return.ts`](./import-return.ts)                                           | Carries the page an import started from, and returns to it  |
