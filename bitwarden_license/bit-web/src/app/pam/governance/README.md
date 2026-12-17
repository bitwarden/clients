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

- Toolbar: `bit-search` over item and shared-folder labels, and a `bit-filter-menu` of shared folders in a
  "Reachable" and a "Protected" section. An item matches when it sits in any selected folder.
- Columns: Item, "No enabled rule in", "Enabled rule in" and the governing rules. Folders render through
  `app-governance-folder-chips`: the first as a chip, the rest behind a "+N" popover. Items sort with
  protected ones first, then alphabetically.
- A shared folder is a link only when `governance-links.ts` says the viewer can open it, and plain text
  otherwise.
- Empty states are derived, not stored: `no-rules` (the organization has no access rule), `no-gaps`, `no-search`, `no-filter` and `unavailable`.
- Summary strip (`app-governance-coverage-summary`): coverage gaps, shared folders covered and items covered, each an `app-governance-tile`. A card exists only for a non-null metric.
- Items open in the vault item dialog (view, or edit when the viewer may edit), and a rule links to its edit page with `?from=coverage` so Back returns here.
- Export: one button writes the rows on screen as CSV, every field quoted and formula characters escaped by `toSafeCsv`.

## Not done

- `AccessAuditComponent` does not take `ruleId`, `cipherId` or `kind` query params yet.
