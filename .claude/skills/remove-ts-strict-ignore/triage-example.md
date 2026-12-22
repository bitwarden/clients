# Triage Example — admin-console

A worked example of the triage output format described in SKILL.md, from a real pass over the
`@ts-strict-ignore` files in `libs/admin-console/` and `apps/web/src/app/admin-console/`.
Reuse the structure (ticket grouping, `Depends on:` links, execution order, per-ticket
verification), not the specific files or fix approaches.

> **Note on the fix approaches below.** This triage predates rules 1, 2 and 5 in SKILL.md. It
> reaches for `!` (definite assignment) as its default remedy and in one place widens a
> component's own field to `| null`. **SKILL.md's rules win.** Prefer a property-bag constructor
> or a real initializer over `!`, and keep `| null` to external API boundaries. Ticket 3 is also
> built around converting existing enums — rule 6 now says to leave those alone and file a
> separate ticket. The value here is the triage _structure_, not these remedies.

---

## Context

The files in `libs/admin-console/` and `apps/web/src/app/admin-console/` suppressed with
`@ts-strict-ignore` are triaged below. This document triages each file into a Jira ticket (or groups trivial ones into a
catch-all) so the team can systematically eliminate the suppressions and achieve type safety
across the admin-console domain.

The triage criteria:

- **Own ticket**: non-trivial effort, cascades to callers, or is a meaningful type-safety improvement
- **Catch-all ticket**: single-file, no caller impact, ~5–15 min fix (add `| undefined`, `!`, or initializer)

---

## Files Confirmed as Already Compliant (no ticket needed)

| File                                                       | Reason                                                |
| ---------------------------------------------------------- | ----------------------------------------------------- |
| `libs/.../organization-user-accept-init.request.ts`        | No `@ts-strict-ignore` present; fully typed           |
| `libs/.../organization-user-reset-password.request.ts`     | Constructor properly typed; no actual violations      |
| `apps/web/.../organization-user-reset-password.service.ts` | No violations detected; well-typed service            |
| `apps/web/.../enroll-master-password-reset.component.ts`   | Static utility; no state, no violations               |
| `apps/web/.../create-organization.component.ts`            | No significant violations; all properties initialized |

---

## Ticket Breakdown

---

### TICKET 1 — Own Ticket (Medium)

**Title:** `[TS-Strict] Fix type safety in OrganizationUser view models`

**Files:**

- `apps/web/src/app/admin-console/organizations/core/views/organization-user.view.ts` (49 lines, 14 uninitialized props)
- `apps/web/src/app/admin-console/organizations/core/views/organization-user-admin-view.ts` (57 lines, 11 uninitialized props)

**Why own ticket:** These are core view models used throughout members/groups/collections flows. They use
`Object.assign(new OrganizationUserView(), response)` factory patterns. Fixing requires either
adding `| undefined` to all properties (and updating consumers) or using definite assignment
assertions (`!`) where `fromResponse()` always sets the value. Callers may need null-guard updates.
Also has null-unsafe `response.collections.map()` / `response.groups` access.

**Fix approach:** Add `!` assertions for properties guaranteed by `fromResponse()`, add `| null` or `| undefined` where genuinely optional (e.g. `externalId`, `ssoExternalId`). Add null guards for `.collections` and `.groups` array access.

---

### TICKET 2 — Own Ticket (Medium)

**Title:** `[TS-Strict] Fix type safety in Group view/request models`

**Files:**

- `apps/web/src/app/admin-console/organizations/core/views/group.view.ts` (16 lines)
- `apps/web/src/app/admin-console/organizations/core/views/group-details.view.ts` (22 lines)
- `apps/web/src/app/admin-console/organizations/core/services/group/requests/group.request.ts` (9 lines)

**Why own ticket:** Group models are used across groups management. The view pattern
(`Object.assign` + uninitialized props) needs the same treatment as Ticket 1. `group-details.view.ts`
also has a null-unsafe `response.collections` access that needs a guard.

**Fix approach:** Add `!` assertions for `fromResponse()`-guaranteed properties, `| undefined` for
genuinely optional ones (e.g. `externalId`). Add null guard for `response.collections`.

---

### TICKET 3 — Own Ticket (Medium)

**Title:** `[TS-Strict] Fix type safety in access-selector models`

**Files:**

- `apps/web/src/app/admin-console/organizations/shared/components/access-selector/access-selector.models.ts` (159 lines)

**Why own ticket:** This is a foundational shared model file used by both collection and member
dialogs. Contains TypeScript enums in violation of ADR-0025 (`CollectionPermission`,
`AccessItemType`) that need conversion to const objects, plus discriminated union types that
need exhaustive narrowing. This has cascade impact on any file importing these enums.

**Fix approach:** Convert enums to `const` objects with type aliases per ADR-0025. Tighten union
type narrowing. Remove `@ts-strict-ignore`.

**Note:** Should be done before or alongside collection-dialog and member-dialog tickets (Tickets 5 & 6)
since they import these enums.

---

### TICKET 4 — Own Ticket (Medium)

**Title:** `[TS-Strict] Fix type safety in org route guards`

**Files:**

- `apps/web/src/app/admin-console/organizations/guards/org-permissions.guard.ts` (127 lines)
- `apps/web/src/app/admin-console/organizations/guards/is-enterprise-org.guard.ts` (75 lines)
- `apps/web/src/app/admin-console/organizations/guards/is-paid-org.guard.ts` (74 lines)

**Why own ticket:** Guards are foundational routing infrastructure used across many routes. Issues
include: untyped `permissionsCallback` parameter, implicit `any` on Observable narrowing, null
safety on org property access. Worth addressing together since the 3 guards share similar
patterns and are all in the same directory.

**Fix approach:** Add explicit type annotations to callback parameters, add null guards before org
property access, properly type route parameter access.

---

### TICKET 5 — Own Ticket (High)

**Title:** `[TS-Strict] Fix type safety in CollectionDialog component`

**Files:**

- `apps/web/src/app/admin-console/organizations/shared/components/collection-dialog/collection-dialog.component.ts` (633 lines)

**Why own ticket:** Large, complex component. Multiple uninitialized observable properties,
`orgExceedingCollectionLimit!` non-null assertion without constructor guarantee, complex
FormGroup with optional/required controls. High surface area — warrants focused, careful work.

**Depends on:** Ticket 3 (access-selector.models.ts enum conversions)

**Fix approach:** Add `!` assertions where ngOnInit guarantees assignment, properly type FormGroup
controls, ensure non-null assertions are justified or replaced with proper initialization.

---

### TICKET 6 — Own Ticket (High)

**Title:** `[TS-Strict] Fix type safety in MemberDialog component`

**Files:**

- `apps/web/src/app/admin-console/organizations/members/components/member-dialog/member-dialog.component.ts` (large)

**Why own ticket:** Complex dialog managing invitations, roles, collections, groups, Secrets
Manager access. Multiple uninitialized observable properties, enum usage (violates ADR-0025),
complex FormGroup typing. Large surface area — warrants focused, careful work.

**Depends on:** Ticket 3 (access-selector.models.ts enum conversions)

**Fix approach:** Add `!` assertions where constructor/ngOnInit guarantees assignment, convert
local enums to const objects, properly type FormGroup controls.

---

### TICKET 7 — Own Ticket (Medium)

**Title:** `[TS-Strict] Fix type safety in bulk member operation components`

**Files:**

- `apps/web/src/app/admin-console/organizations/members/components/bulk-confirm/bulk-confirm-dialog.component.ts` (92 lines)
- `apps/web/src/app/admin-console/organizations/members/components/bulk-delete-dialog/bulk-delete-dialog.component.ts` (75 lines)
- `apps/web/src/app/admin-console/organizations/members/components/bulk-enable-sm-dialog/bulk-enable-sm-dialog.component.ts` (64 lines)
- `apps/web/src/app/admin-console/organizations/members/components/bulk-remove-dialog/bulk-remove-dialog.component.ts` (59 lines)
- `apps/web/src/app/admin-console/organizations/members/components/bulk-restore-revoke/bulk-restore-revoke.component.ts` (121 lines)
- `apps/web/src/app/admin-console/organizations/members/components/bulk-status/bulk-status.component.ts` (95 lines)

**Why own ticket:** All 6 bulk operation components share similar patterns (constructor-assigned
properties, `async forEach`, `any`-typed intermediate values, null-unsafe error access). Grouping
them in one ticket makes sense — consistent fix patterns, same directory, related functionality.

**Key issues per file:**

- `bulk-delete-dialog`: `error: string = null` → `string | null`; `catch (e)` unknown type
- `bulk-restore-revoke`: `keyedErrors: any`, `keyedFilteredUsers: any`; async/forEach antipattern
- `bulk-status`: `keyedErrors: any`; `hasOwnProperty` unsafe pattern
- `bulk-confirm`: `filteredUsers` inherited property without class-level definition
- `bulk-enable-sm`: `title: null` passed where string expected

---

### TICKET 8 — Own Ticket (Medium)

**Title:** `[TS-Strict] Fix type safety in OrganizationLayout and VaultHeader components`

**Files:**

- `apps/web/src/app/admin-console/organizations/layouts/organization-layout.component.ts`
- `apps/web/src/app/admin-console/organizations/collections/vault-header/vault-header.component.ts`

**Why own ticket:** `organization-layout.component.ts` has 9 uninitialized observable properties
assigned in `ngOnInit` — needs `!` assertions or `readonly` + constructor assignment. VaultHeader
has 5 uninitialized `@Input()` properties that should be typed as optional (`?: T`) since Angular
cannot guarantee them at construction time, and callers may need updates.

**Fix approach:** For layout: add `!` assertions (ngOnInit guarantees assignment). For VaultHeader:
mark `@Input()` properties as optional (`?: T`) or use signal inputs with `required: true`.

---

### TICKET 9 — Own Ticket (Medium)

**Title:** `[TS-Strict] Fix type safety in two-factor setup component`

**Files:**

- `apps/web/src/app/admin-console/.../settings/two-factor-setup.component.ts`

**Why own ticket:** Requires auditing an inherited base class, so the fix is not confined to one
file and may cascade to other subclasses — it fails the catch-all criteria of single-file with no
caller impact.

**Fix approach:** Audit the base class for untyped or uninitialized members first, fix there, then
add the missing annotations in the subclass. Check for other subclasses before changing the base.

---

## Catch-All Ticket (Low-effort, single-file, no caller impact)

**Title:** `[TS-Strict] Catch-all: Remove @ts-strict-ignore from simple request/model files`

**Files (all single-file fixes, no cascade):**

| File                                                                         | Fix needed                                                                                                                                   |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `libs/.../bulk-collection-access.request.ts` (9 lines)                       | Add explicit types to 3 array properties                                                                                                     |
| `libs/.../organization-user-update.request.ts` (13 lines)                    | Type `collections` array, `permissions: PermissionsApi \| undefined`                                                                         |
| `libs/.../organization-user-accept.request.ts` (7 lines)                     | Add `string` type annotations                                                                                                                |
| `libs/.../organization-user-invite.request.ts` (14 lines)                    | Type array props, `permissions: PermissionsApi \| undefined`                                                                                 |
| `libs/.../organization-user-reset-password-enrollment.request.ts` (11 lines) | Add `string` type to `resetPasswordKey`                                                                                                      |
| `apps/web/.../settings/delete-organization-dialog.component.ts`              | `loaded`/`organization` via property-bag or initializer; `FormControl<Verification \| null>` (Angular forms are null-by-design — see rule 1) |
| `apps/web/.../settings/account.component.ts`                                 | `org!`, `publicKeyBuffer!`, async-assigned props                                                                                             |
| `apps/web/.../sponsorships/families-for-enterprise-setup.component.ts`       | Validate `!` assertions; add `familyPlan` init                                                                                               |
| `apps/web/.../manage/user-confirm.component.ts`                              | `fingerprint: string \| undefined`, `formPromise` type                                                                                       |
| `apps/web/.../reporting/organization-reporting-routing.module.ts`            | Fix return type: `string \| undefined`                                                                                                       |

---

## Suggested Execution Order

1. **Ticket 3** (access-selector models) — unblocks Tickets 5 & 6
2. **Ticket 1** (user view models) — foundational, unblocks others
3. **Ticket 2** (group view/request models) — foundational
4. **Ticket 4** (guards) — standalone, low risk
5. **Ticket 7** (bulk components) — standalone cluster
6. **Ticket 8** (layout + vault header) — standalone
7. **Ticket 5** (CollectionDialog) — after Ticket 3
8. **Ticket 6** (MemberDialog) — after Ticket 3
9. **Ticket 9** (two-factor setup) — standalone; audit the base class first
10. **Catch-all** — can be done anytime, parallelizable

---

## Verification (per ticket)

1. Remove `@ts-strict-ignore` from the affected files
2. Run: `pnpm exec nx lint web` (or `pnpm exec nx lint @bitwarden/admin-console`) — no new lint errors
3. Run: `pnpm exec tsc-strict` — no strict type errors (plain `tsc` cannot detect them; see SKILL.md step 2)
4. Run relevant tests: `pnpm exec nx test web --testFile=<path>` for any spec files
5. For model/view changes, grep for usages and verify callers compile cleanly
