# Coverage

The Coverage page (`/organizations/:id/pam/access-coverage`, behind `FeatureFlag.PamGovernance`
and `governanceAccess`) is a single top-level page under Privileged Controls, with no parent shell, no
child routes and no breadcrumb. It reads everything through `GovernanceDataService`
(`governance-data.service.ts`), implemented by `DefaultGovernanceDataService` over
`GovernanceApiService`. The SDK has no governance client, so `DefaultGovernanceApiService` reads the
endpoints over HTTP, the same deliberate exception as `../access-audit/`. Responses carry ids and
numbers only; names are resolved locally. The route provides `GovernanceService` and
`AccessNameResolverService`, and the component calls `GovernanceService.load(organizationId)` when it
opens and again on refresh and on live access events.

## Product rule

A metric is shown only when it is computed over the whole organization; otherwise it is not shown at
all. No partial figure, no zero stand-in, no "partial data" badge, and nothing on the page says what
is hidden. In the snapshot a metric is therefore a value or `null`.

## Endpoints used

Both are under `organizations/{orgId}/pam/governance`, authorized by AccessReports.

| Route         | Used for                                          | Hides the metric when                                             |
| ------------- | ------------------------------------------------- | ----------------------------------------------------------------- |
| `summary`     | coverage figures, rule total and gating-gap count | the read fails (a 403 or 404 is the `unavailable` state)          |
| `gating-gaps` | the gating-gaps table (paged to the end)          | the cap is hit, a read fails, or the pages are not one whole list |

`GOVERNANCE_PAGE_CAP` is 20 pages of 500. Both reads happen together in `load()`.

## Gating gaps

An item in two or more collections where an enabled rule governs at least one and another is governed
by none is reachable through the ungoverned one without meeting the rule. The Coverage page lists them
with the gated and ungated collections and the governing rules. A name the viewer cannot resolve
(an item they never held, a collection they cannot read, another member's default collection, a rule
without ManageAccessRules) shows `Unknown item (5d1c3d57)`-style labels, stable across reloads.

The server pages this list by offset and recomputes it per page, so a gap opening or closing mid-read can
repeat an item or skip one. The list counts as whole only when every page reports the same `totalCount`,
the rows add up to it, and no item repeats (`isConsistentGapList`); otherwise it is hidden like any other
incomplete read. Once the whole list is read, its length replaces the summary's count so the finding, the
export and the table agree. Reads from the first load and from live pushes can overlap; only
the latest one started writes the page, so an older read finishing last cannot put back a snapshot
without the list.

## Coverage view

The page (`access-coverage`) is a coverage view over the gating-gap rows. Pure logic
lives in `governance-coverage.ts` (summary figures, view state, search and folder filtering, folder
options, sort order, `splitFolders`); the page only wires it to signals.

- Summary strip (`app-governance-coverage-summary`): coverage gaps, shared folders covered and items
  covered, each a `app-governance-tile` under an `sr-only` "Summary" heading. A card exists only for a
  non-null metric: no zero, dash, note or tooltip stands in for a hidden one, and with every metric
  null nothing renders, heading included. A gap count of 0 is a computed value and shows as 0.
  Percentages come from the covered and total counts. While the list loads the strip shows three
  skeleton cards and a status line.
- Toolbar: `bit-search` over item and shared-folder labels, and a `bit-filter-menu` of shared folders
  in a "Reachable" and a "Protected" section. An item matches the filter when it sits in any selected
  folder.
- Columns: Item, "No enabled rule in" (`ungatedCollections`) and "Enabled rule in" (`gatedCollections`),
  plus the governing rules. "Reachable through" and "Protected in" are the popover titles. Folders render through `app-governance-folder-chips`: the first folder as
  a chip, the rest behind a "+N" button that opens a popover. The button's accessible name carries the
  visible "+N". Items sort with protected ones first, then alphabetically; reversing the direction
  inverts both.
- Links: an item or folder is a link only when `governance-links.ts` says the viewer can open it, and
  plain text otherwise, never a dead anchor.
- Empty states are derived, not stored: `no-rules` from `rules.total === 0` (absent when that metric is
  null), `no-gaps`, `no-search`, `no-filter`, and `unavailable` when the list is withheld. The
  unavailable state does not say why.
- The data has no username (the server returns ids and numbers, and the name is resolved locally), so
  the Item cell is an icon tile and the name only; the design's username line is a deliberate omission.
- Deliberate differences from the prototype design: the summary cards reuse `app-governance-tile`, so
  they carry an icon and the tile label typography; the page keeps its "Rules" column; the
  actions column is 64px and holds one control per row, an edit-item link that is always visible (not
  only on row hover) so it stays reachable by keyboard and touch. The scan-failed state is the one empty state and does not say what is hidden beyond
  the failed scan.

## Export

One Export button writes the rows on screen (after search and filters) as CSV, with every field quoted and
formula characters escaped by `toSafeCsv` (`GovernanceExportService.getBypassingItemsCsv`).

## Not done

- `AccessAuditComponent` does not take `ruleId`, `cipherId` or `kind` query params yet, so links go to
  the unfiltered audit page.
