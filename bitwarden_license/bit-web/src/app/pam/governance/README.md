# Coverage

The Coverage page (`/organizations/:id/pam/access-coverage`, behind `FeatureFlag.PamGovernance` and
`governanceAccess`) is a single top-level page under Privileged Controls, with no parent shell, no child
routes and no breadcrumb. It reads everything through `GovernanceDataService`, implemented by
`DefaultGovernanceDataService` over `GovernanceApiService`. The SDK has no governance client, so
`DefaultGovernanceApiService` reads the endpoints over HTTP, the same deliberate exception as
`../access-audit/`. Responses carry ids only; names are resolved locally. The route provides
`GovernanceService` and `AccessNameResolverService`, and the component calls
`GovernanceService.load(organizationId)` when it opens, on refresh and on live access events.

## Product rule

A metric is shown only when it is computed over the whole organization; otherwise it is not shown at all.
No partial figure, no zero stand-in, no "partial data" badge, and nothing on the page says what is hidden.

## Endpoints used

Under `organizations/{orgId}/pam/governance`, authorized by AccessReports.

| Route         | Used for                                 | Hides the metric when                                             |
| ------------- | ---------------------------------------- | ----------------------------------------------------------------- |
| `gating-gaps` | the gating-gaps table (paged to the end) | the cap is hit, a read fails, or the pages are not one whole list |
| `summary`     | coverage figures, rule total             | the read fails (a 403 or 404 is the `unavailable` state)          |

`GOVERNANCE_PAGE_CAP` is 20 pages of 500.

## Gating gaps

An item in two or more collections where an enabled rule governs at least one and another is governed by
none is reachable through the ungoverned one without meeting the rule. The page lists them with the gated
and ungated collections and the governing rules. A name the viewer cannot resolve shows an
`Unknown item (5d1c3d57)`-style label, stable across reloads.

The server pages this list by offset and recomputes it per page, so a gap opening or closing mid-read can
repeat an item or skip one. The list counts as whole only when every page reports the same `totalCount`,
the rows add up to it, and no item repeats (`isConsistentGapList`); otherwise it is hidden. Reads from the
first load and from live pushes can overlap; only the latest one started writes the page.

## Coverage view

Pure logic lives in `governance-coverage.ts` (view state, search and folder filtering, folder options, sort
order); the page only wires it to signals.

- Summary strip (`app-governance-coverage-summary`): coverage gaps, shared folders covered and items
  covered, each a `app-governance-tile` under an `sr-only` "Summary" heading. A card exists only for a
  non-null metric: no zero, dash, note or tooltip stands in for a hidden one, and with every metric
  null nothing renders, heading included. A gap count of 0 is a computed value and shows as 0.
  Percentages come from the covered and total counts. While the list loads the strip shows three
  skeleton cards and a status line.
- Toolbar: `bit-search` over item and shared-folder labels, and a `bit-filter-menu` of shared folders
  in an "Accessible in" and a "Controlled in" section. An item matches the filter when it sits in any selected
  folder.
- Columns: Item, "Accessible in" (`ungatedCollections`) and "Controlled in" (`gatedCollections`). The same two
  names are the popover titles, and an empty cell shows a dash. Folders render through `app-governance-folder-chips`: the first folder as
  a chip, the rest behind a "+N" button that opens a popover. The button's accessible name carries the
  visible "+N". Items sort with protected ones first, then alphabetically; reversing the direction
  inverts both.
- Links: an item or folder is a link only when `governance-links.ts` says the viewer can open it, and
  plain text otherwise, never a dead anchor.
- Empty states are derived, not stored: `no-rules` from `rules.total === 0` (absent when that metric is
  null), `no-gaps`, `no-search`, `no-filter`, and `unavailable` when the list is withheld. The
  unavailable state does not say why.
- The server returns no username. The Item cell shows the viewer's own decrypted copy's subtitle (the login username) under the name, and nothing for an item the viewer holds no copy of.
- A failed read (as opposed to a withheld list) sets `GovernanceService.loadFailed`; the page then keeps the toolbar and table header and shows the error in the table body.
- Deliberate differences from the prototype design: the summary cards reuse `app-governance-tile`, so
  they carry an icon and the tile label typography; the page keeps its "Rules" column; the
  actions column is 64px and holds one control per row, an edit-item link that is always visible (not
  only on row hover) so it stays reachable by keyboard and touch. The scan-failed state is the one empty state and does not say what is hidden beyond
  the failed scan.

- Items open in the vault item dialog (view, or edit when the viewer may edit), and a rule links to its edit page with `?from=coverage` so Back returns here.

## Export

One Export button writes the rows on screen (after search and filters) as CSV, with every field quoted and
formula characters escaped by `toSafeCsv` (`GovernanceExportService.getBypassingItemsCsv`).

## Not done

- `AccessAuditComponent` does not take `ruleId`, `cipherId` or `kind` query params yet.
