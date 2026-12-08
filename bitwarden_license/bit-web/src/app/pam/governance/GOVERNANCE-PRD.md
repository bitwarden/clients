# Privileged Controls Coverage: Jobs to be Done and PRD

Status: draft, based on the build as of 2026-12-08. Tracked in PAM-678 (server) and PAM-679 (web vault). The feature flag key is `pam-678-governance-coverage`.

"Privileged Controls" is the PAM product (`bitwarden_license/bit-web/src/app/pam`). This page is about coverage of **vault items and collections by PAM access rules**. It is not about admin-role posture.

## 1. Problem

Enterprise admins create access rules, but have no place to answer: "Are the things that matter actually under a rule, and can any of them be reached without meeting it?" Coverage cannot be answered on the Access rules or Audit log pages.

## 2. Users

| User                             | Why they care                                                                 | Access                                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Organization owner / admin       | Accountable for the organization's privileged-access posture                  | Full page                                                                                                 |
| Custom role with `AccessReports` | Compliance or security reviewer who should see posture without managing rules | Page with rule id labels only (`Rule (c8e4a1d2)`); no rule names or links, because they cannot list rules |
| Providers                        | Out of scope                                                                  | None                                                                                                      |

Enterprise organizations only (bit-web), and only where the Pam feature and the governance flag are on.

## 3. Jobs to be done

Format: _When \_**, I want to \_**, so I can \___._

### Primary: coverage (most important)

1. **Know what is governed.** When I review our privileged-access posture, I want to see how many shared folders and items are covered by an enabled access rule, so I can say what share of the organization is protected.
2. **Find gating gaps.** When an item sits in several collections, I want to see items that are gated in one collection but ungated in another, so I can close the path that bypasses the rule.

### Secondary

5. **Take it to someone else.** When I report to an auditor or manager, I want a CSV export of the rows on screen, so I don't re-key figures.
6. **Act on a finding.** When the page lists an item that bypasses a rule, I want to open it to edit it, and to open the rule that governs it, so I don't hunt for it.

Out of scope for this page: access activity, leases, approvals, rotation state and rule changes. The Audit log, Rotation and Access rules pages own them.

## 4. Product rules

These were set explicitly by the product owner and override convenience.

- **Complete or hidden.** A metric is shown in full or not at all. There is no partial figure, "partial data" state, "not shown" line, or any text that mentions or explains a hidden metric.
- **No scoring.** No composite posture score. Coverage is the headline.
- **One page, no dashboard.** "Coverage" is a single top-level page at `access-coverage` under Privileged Controls, with no parent shell, child routes, tabs or breadcrumbs. A summary strip of tiles (coverage gaps, shared folders covered, items covered) sits above one `bit-table-v2` of gating-gap items with search and a shared-folder filter. There are no charts. Colour comes from theme tokens (light and dark). The one row action is editing the item. Export is one button that writes the rows on screen as CSV.
- **No "server update" wording** anywhere in the UI or docs. The server is ours to change.
- **Actionable.** Items and rules deep-link to the page that fixes them, only when the viewer can open it.
- **Privacy.** The server returns ids and numbers only. Names are decrypted and resolved in the client. Nothing decrypted is logged.

## 5. Scope

### In scope (v1)

- Top-level "Coverage" entry under Privileged Controls in the organization navigation.
- Summary strip: coverage gaps, shared folders covered and items covered.
- Gating-gaps table: items reachable through a collection no enabled rule governs, with the folders that gate them and the ones that do not, and the governing rules.
- CSV export of the rows on screen with formula-injection neutralization.
- Server endpoints under `GET organizations/{orgId}/pam/governance/`: `summary` and `gating-gaps`. Authorized for owner, admin, or custom role with AccessReports. Gated by the Pam and PamGovernance flags.

### Out of scope

- Providers.
- A composite score.
- A dashboard, tiles of attention findings, and shared-folders, rotation, access-activity and rule-change reports.
- Self-hosted, non-Enterprise plans.
- Acting on findings inside the page beyond opening the item to edit it.

## 6. Metrics and definitions

| Metric              | Definition                                                                                              | Hidden when                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Governed collection | Collection covered by at least one **enabled** rule                                                     | Summary unavailable                                        |
| Governed item       | Item in at least one governed collection                                                                | Summary unavailable                                        |
| Gating gap          | Item in 2 or more collections where at least one is governed by an enabled rule and at least one is not | List unavailable, past the page cap, or not one whole list |

## 7. Requirements

### Functional

1. Visible only to owner, admin, and custom role with AccessReports, in Enterprise orgs with the flags on.
2. Every figure follows "complete or hidden" (section 4). No empty placeholders referencing missing data.
3. Gating gaps are listed with the gated and ungated folders and the governing rules.
4. Unresolved names show a stable fallback label (`Unknown item (5d1c3d57)`, `Unknown shared folder (0b6f8f0e)`, `Rule (c8e4a1d2)`).
5. Export neutralizes CSV formula characters.

### Non-functional

- Angular standalone, OnPush, signals; `tw-` Tailwind classes with theme tokens only; strings only in `apps/web/src/locales/en/messages.json`.
- No charts on the page; colour comes from theme tokens, selected per light and dark mode.
- Server calls recompute in memory over all organization ciphers. Acceptable for v1, a known limit for very large orgs.
- No decrypted data or names in logs or error messages.

## 8. Success measures (proposed, not agreed)

- Share of admins who open the page at least monthly.
- Coverage percentage trend per organization over time.
- Gating gaps found and subsequently closed.
- Export usage.
- Support tickets asking "which items are protected".

## 9. Current state

| Area                                                   | State                                                                                                                                                          |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server endpoints, unit and in-memory integration tests | Built                                                                                                                                                          |
| Client: Coverage page, export, API layer               | Built                                                                                                                                                          |
| Not yet verified                                       | The page against the local stack with gating-gap data; dark mode; custom (AccessReports-only) and owner logins; cross-org isolation; Swagger output; Storybook |

## 10. Open questions and caveats

1. **Default "My Items" collections** count as gating paths and usually appear as unresolved names. Decide whether to exclude them.
2. **Scalability.** Each server call loads all organization ciphers. Needs caching or incremental computation before large orgs.
3. **Raw-HTTP exception.** Governance reads use `ApiService` directly (a second exception after access-audit to the SDK-first rule). Needs sign-off from the PAM team.
4. **Trends.** Coverage over time needs stored snapshots, which do not exist yet.
