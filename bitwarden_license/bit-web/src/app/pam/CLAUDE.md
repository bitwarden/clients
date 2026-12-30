# PAM web UI (`bitwarden_license/bit-web/src/app/pam`)

Commercial home for Privileged Access Management: the access-rules admin UI, the
requester's leasing flow, and the approver's inbox. Gated behind `FeatureFlag.Pam`
(`pm-37044-pam-v-0`).

## Surfaces

- `bit-pam/src/` (`abstractions/`, `helpers/`, `date/`, `services/`), the framework-agnostic
  contract layer: domain types and error helpers (`abstractions/access-rule.ts`,
  `abstractions/access-lease.ts`), the abstract service contracts, pure helpers, and the SDK-backed
  services. Re-exported via `bit-pam/src/index.ts`. No
  Angular runtime APIs here; keep it that way so this stays unit-testable without a
  TestBed. Type-only imports of component-library option shapes (e.g.
  `SimpleDialogOptions`) are fine, since they are erased at compile time.
- `access-rules/`, list (`access-rules.component`, with `services/access-rules.service.ts`) and the
  routed create/edit page (`access-rule-edit.component`), at `access-rules`, `access-rules/new`,
  `access-rules/:accessRuleId`.
- `access-rules/access-rule-edit/ip-allowlist/`, the `ip_allowlist` condition's CIDR
  editor plus its validators (delegates to the SDK's `is_valid_cidr`). The editor is a
  thin view over a `FormArray` owned by the edit page's form group (passed in via a
  `cidrArray` input): the array-level validators live on the host control so validity
  flows through the parent form, and the page disables the array while the condition is
  off. Per-row CIDR validation rides on each pushed control.
- `access-requests/`, the user-scoped "Access requests" page at `/pam`: a tabbed shell
  (`access-requests.component`) over Approvals, My requests, and History, plus the
  shareable single request at `/pam/requests/:id`. `MyAccessService`,
  `ApproverInboxService`, and `AccessNameResolverService` are provided on the SHELL
  ROUTE, not on the component, because routed children inherit a parent route's
  providers but not a component's. That is what lets the tabs share one load.
- `access-requests/access-request-route/`, `/pam/requests/:id`. A real route, not a
  click handler, because the rows link to it and both the requester's and the approvers'
  emails deep-link to it; but a DIALOG over the shell rather than a page of its own. It
  is a fourth child of the shell route, so the header and tab bar stay mounted;
  `access-request-route.component` is the host (opens the dialog, renders the tab the
  caller came from behind it, and on close REPLACES the URL with `/pam/<that tab>`, so a
  dismissed dialog is never left addressable and never stacked on top of), and
  `access-request-dialog.component` is the view. The same link serves both sides, so the
  dialog's footer follows `viewer$`: Start / Cancel / End for the requester, Approve /
  Deny, Withdraw approval or Revoke for an approver, never the other side's. Approver
  actions go through the shell's `ApproverInboxService`, which also decides whether the
  viewer may take them, and their confirms and toasts through `ApproverActionsService`,
  the one the Approvals and History tabs use. It is provided on each component, since a
  route provider never reaches a dialog. `originTab` picks the tab off the previous
  navigation's URL, matched on the whole `/pam/<tab>` shape (`tabFrom` returns undefined
  for anything else), so an approver opening a row keeps the Approvals inbox behind the
  dialog rather than watching it swap to their own requests. With no tab to read, from outside the
  tabs or on a cold load, the fallback follows the viewer: Approvals for an approver,
  My requests for the requester. No tab renders until `viewer$` resolves, so neither
  lands behind the dialog first; a load that settles without a request (not found or
  failed) falls back to My requests. Do not step the browser back on close instead: the
  router's `previousNavigation` says only that this SPA session navigated before, never
  that the browser has an entry below this one to go back to.
  `AccessRequestDetailService` is provided on the host component, not the route config,
  because it reads the `:id` off `ActivatedRoute`: a route-level provider resolves in
  the route's environment injector, where that lookup falls through to the root route.
  The host hands the service to the dialog through `DIALOG_DATA` for the same reason:
  `DialogService` builds the dialog's injector from the root one.
- `approvals/`, the approver side: the SDK-backed inbox data service, the decide
  dialog, the privilege check, and the route guard.
- `request-summary/`, the item and "Request details" cards shared by the decide dialog
  and the `/pam/requests/:id` dialog.
- `access-audit/`, the Admin Console's PAM audit log at `audit`: the page, the event
  drawer, and export. It reads over HTTP through `AuditApiService` (see "SDK-first").
- `rotation/`, the Admin Console's rotation pages at `rotation` (access connectors and
  managed credentials), lazy-loaded from `rotation.routes.ts` behind
  `FeatureFlag.PamAccessConnector`.
- `overview/`, the Admin Console's Coverage page at `overview`, labelled "Overview"
  in its page title, side nav item and tab, as in the Figma frames (one string,
  `pamCoverageOverview`). Behind `FeatureFlag.PamGovernanceCoverage` and
  `Organization.canAccessCoverage` (`usePam` + `canAccessReports`, never a provider user), so a
  Custom member holding only `AccessReports` reaches it. Lazy-loaded through `coverage.routes.ts`,
  whose route provides the page's services so stories and specs can stand in their own. It lists
  the coverage gaps (items an enabled rule governs in one shared folder that stay reachable,
  ungoverned, through another) in a `bit-table-v2` with search, a shared folder filter and an
  alphabetical sort; it re-reads after an edit saves, never on its own, and does so behind the
  table so search and filter survive. An item the viewer can edit (`CoverageGapRow.canEdit`:
  `canEditAllCiphers`, or their own copy allows it and is not a gated item's restricted copy) has
  a linked name and an Edit button that open the Admin Console's edit dialog through
  `CoverageItemEditService`, the way the organization reports do. That service,
  `AdminConsoleCipherFormConfigService` and `RoutedVaultFilterService` are provided on the page
  COMPONENT, not the route, because the form config reads the organization off this route's
  params. The dialog opens with Delete hidden (`hideDelete`), the item's vault shown read-only
  (`showVaultInAdminConsole`) and the form's own "Item saved" toast off (`hideSaveToast`). Each
  save re-reads the gaps behind the open dialog, and the page shows ONE toast titled "Item saved"
  whose detail says where the item stands: `pamCoverageGapNotClosed` (still listed),
  `pamCoverageGapClosed` (gone, still in a controlled folder) or the warning
  `pamCoverageGapClosedUngated` (gone because it left every controlled folder, judged from the
  gap's controlled folders plus each folder's `hasEnabledAccessRule`). Export writes the rows on
  screen (`BitTableV2Component.sorted()`, so after search and filter, in display order) through
  `toSafeCsv`, which escapes formula characters. The item form's Controlled access shared folder
  field belongs to PAM-758. Each row shows the item's icon and subtitle (the username, for a login) the way the vault table does, and each
  folder column shows its first shared folder as an action chip with the rest behind a "+N"
  popover (`coverage-folder-chips`); activating a folder filters the table to it. Controlled
  folders use the chip's `accent-tertiary` (purple) variant, added to the component library for
  this page. The server sends ids only (`GovernanceSdkService.listGatingGaps`, over the SDK's
  `commercial().pam().governance()`), so `CoverageService` names them from local state: the
  synced vault through `AccessNameResolverService` first, then, for a viewer allowed to read the
  whole organization, `getAllFromApiForOrganization` and `collectionAdminViews$`. An unresolved
  name falls back to "Unknown item (…)" / "Unknown shared folder (…)" and the row still loads.
  The summary tiles come with their own story; `coverage-tiles-skeleton` waits
  for them.
- `cipher-view-banner/`, the requester's entry point on an open gated cipher (it lives in
  `bit-pam-components`, with each state's card under `cards/`, the form in `request-access-form/`,
  the popup's sheet around it in `request-access-sheet/`, and the human path's window picker in
  `request-window-fields/`): seven states, six off `cipher_access_state()` (including Unavailable,
  when the rule refuses a request right now, and Access ended) and the licensing block (PM-39423).
  Unavailable also renders for the rule's single-active-lease slot, but not off
  `cipher_access_state()`: that comes off a separate `preCheck` read (`canStartLease`), and only
  under an auto-approving rule (`requestBlockedBySlot`), since a human-approval request is still
  worth making while the slot is held.
  The Request access card, and the Access ended card when a new request is possible, hold the
  Request access button, which folds the request form out in the item view, or opens it in a bottom
  sheet where `CIPHER_VIEW_BANNER_LAYOUT` says `popup` (the extension, which also puts the actions
  above the cards). The licensing block comes FIRST and replaces every other state, active lease
  included, because the server stops releasing a gated cipher's secrets to an unlicensed holder
  whatever lease they hold (`CipherLeaseGate.LeaseCanRelease`); withdrawing a seat withdraws what
  the outstanding leases were carrying, so a countdown here would narrate access no longer being
  served. Withdrawing an outstanding request stays reachable from the vault-row menu and the My
  requests tab, neither of which is licensing-gated; the banner's approved card offers only Start
  access, and only the pending card offers Cancel request. The active card drops Extend and End once
  the lease is inside `ENDING_SOON_THRESHOLD_MS` (five minutes), as the design specifies. The
  licensing block is also the one state not derived from the access-state read: licensing is
  per-member, so it comes off local membership state via `bit-pam/src/services/pam-membership.ts`
  with no round trip, and renders even when that read fails. The signal is tri-state, `undefined`
  until membership lands, so readers test `=== false`, not truthiness; treating "not yet known" as
  licensed flashes the request card and fires its pre-check at someone about to be blocked.
- `bit-pam/src/services/pam-membership.ts`, `callerOrganizations$` (the `getOptionalUserId` +
  `organizations$` pipeline several surfaces here hand-rolled) and `unlicensedForPam`. The
  latter is PRESENTATION policy, which is why it is not on `Organization`: only
  `Organization.canAccessPrivilegedAccess` (`usePam && accessPam`, shaped like
  `canAccessSecretsManager`) is the entitlement the server evaluates. The other three
  conditions decide whether it is honest to say anything at all: no `usePam` (no license to
  be missing), `accessPam !== false` (an un-synced persisted blob is not an answer), not
  `enabled` (a lapsed subscription is the wrong reason), and never a provider user
  (`ProfileProviderOrganizationResponseModel` hardcodes `AccessPam = false` while still
  reporting the client org's `UsePam`). Do not "simplify" it to `!accessPam`.
- `vault-filter-gated-collection/`, the lock glyph beside a governed collection in the
  vault's Filters sidebar. Reads the same server-derived `hasEnabledAccessRule` the
  collection-row badge does, off the sidebar's own collection node.
  `VaultFilterService.buildCollectionTree` rebuilds each node through
  `new CollectionView(...)`, which resets that flag to `false`, so it is carried over
  onto the copy explicitly, rather than re-deriving "governed" from a `listAccessRules`
  read. That read required organization membership, which a provider browsing a client
  org's Admin Console does not have, so it used to fail closed to unmarked there; reading
  the flag instead works identically for members and providers, and in both the
  individual vault and the Admin Console org sidebar (the same
  `VaultFilterSectionComponent` hosts it in both).
- `gated-collection-banner/`, the notice above the vault's item list while a governed
  collection is the active filter, carrying the sidebar lock's sentence verbatim. Like the
  sidebar lock and the collection-row badge, it reads the collection's `hasEnabledAccessRule`;
  both vault pages hand it the open collection. The access-rule reads answer only users who
  can manage access rules, so a surface any member sees must take a collection and read the
  flag, never `listAccessRules`.
- `bit-pam-components/src/vault-filter-controlled-access/`, the vault tables' "Controlled access"
  filter. The multi-select chip (`stateOptions$`, `CONTROLLED_ACCESS_STATE_FILTERS`) offers one
  option per `AccessBadgeState.kind`, labelled like the badge it admits, so its counts match
  the badges on screen; the table ORs the selected options itself. "Ending soon" splits the
  active leases at `ENDING_SOON_THRESHOLD_MS`, so "In use" is the badge's "X left" and a lapsed
  lease is in neither. There is no "Unavailable" option: it needs the server's rule evaluation
  against the caller's IP, and the list views read no per-item state. The states come from the
  caller's own requests (`MyAccessRequestsService`, the `listMyAccessRequests()` read the nav
  count already makes), ranked by `badgesFromMyRequests()`; a gated row the caller holds nothing
  on is Privileged. Never go back to a read per row: 32k gated rows made Chrome refuse the
  requests (PAM-579). Add an option by appending to the list, not by
  branching in `matches$`. The service and the chip factory live in `bit-pam-components`
  because the extension popup binds the same `VAULT_ITEM_FILTER` in `bit-browser`'s
  `provide-pam.ts`, and `bit-browser` cannot import `bit-web`.
- `access-state-badge/`, `vault-row-lease-badge/`, `item-details-state-badge/`: the one
  access-state pill, and the two hosts that render it: a vault row, and the open item's
  name row. The pill and the item-details host live in `bit-pam-components`, and the badge model
  (`access-badge-state.ts`) in `bit-pam`; only `vault-row-lease-badge/` and the pill's stories are
  here. Both hosts follow `AccessRefreshService` so neither can contradict a mutation
  made beside it: the row badge because canceling a request from that row's own menu
  otherwise left the old pill standing until a reload (PAM-200). The row badge reads no
  per-item state: it takes its badge from `MyAccessRequestsService`, the same list the filter
  uses, so it never shows "Unavailable" (the open item's badge and banner still do). The item-details host
  also drops the `active` state, because the banner heading under it already runs that
  countdown on its own timer, but it drops it on a LIVE lease (`liveActiveLease`), not on
  the SDK's `active` ranking, or a lease the server still believes in after it lapsed would
  hide the pill for good (see "A lease running out"). Which badge to show is NOT decided
  here: for one item, the SDK ranks the three states into `CipherAccessStateView.badgeState`, and
  `cipherAccessBadgeState()` only adapts that onto the presentation model (a `kind`
  discriminant, a parsed `Date`).
  Add a state by teaching the SDK, not by re-ranking the parts client-side. The list views are one
  exception, by design: `badgesFromMyRequests()` (`bit-pam/src/helpers/request-list-badges.ts`)
  ranks the caller's own requests the same way, so the list needs no request per row. The other
  is temporary: `withSlotTaken$` (item-details host) re-badges `privileged` and `ready` as
  `unavailable` off `preCheck().canStartLease`, since `cipher_access_state()` carries no slot.
  Remove it once the SDK ranks Unavailable itself (PAM-717).
  `ENDING_SOON_THRESHOLD_MS` (`access-badge-state.ts`) is the five-minute cutoff at which an
  active lease escalates to the danger recipe, a fixed cutoff, not a fraction of the lease's
  length (PM-40498). It is exported rather than private to the badge because the cipher-view
  banner escalates on it too: that surface has the `active` badge suppressed, so its heading is
  the only countdown there and has to carry the warning itself. A new countdown must read this
  constant, not restate five minutes.
- `collection-access-rule-callout/`, the callout flagging a gated collection inside the collection
  edit dialog. Like the sidebar lock and the banner, gating comes from the collection's
  server-derived `hasEnabledAccessRule`, not from the rule read. Only users who can manage access
  rules see the governing rules named and linked.
- `row-activation/`, `pamActivateRow`: forwards a click on a table row's empty space to the row's
  `data-pam-row-activator` control, through vault's `isRowActivationClick`.
- `services/`, this folder's own services, among them `AccessRulesService`,
  `GovernedCollectionsService`, `PamRevealedCipherService` and the nav badge. The SDK-backed
  implementations of the `abstractions/` contracts are in `bit-pam/src/services/`.
- `testing/`, builders shared across specs (`decision-builders.ts`).

## SDK-first

Every PAM call goes through the Rust SDK (`client.commercial().pam()`), never HTTP. The one
exception left is `access-audit/`: `AuditApiService` reads the audit trail over HTTP because the
SDK has no audit client yet (see `access-audit/README.md`).
`AccessRuleSdkService`, `AccessRequestSdkService`, `AccessLeaseSdkService`,
`ApprovalSdkService` and `GovernanceSdkService` (the Coverage page's gating gaps) are the abstract
contracts; `bit-pam/src/services/*-sdk.service.ts` compose the
SDK client. `ApprovalSdkService` (`bit-pam/src/services/approvals-sdk.service.ts`) covers the
approver-facing surface (the pending inbox, the approved requests that can still give access, the
ended history a page at a time, recording a decision, and withdrawing an approval) via
`commercial().pam().approvals()`. The Approvals tab reads the inbox and the approved requests,
never the history. The History tab's `HistoryPageService` reads one page: the server filters,
orders (newest request first) and counts it, and also returns the Requester and Shared folders options,
so the tab has no client-side search, filter or sort.

**If a PAM capability turns out to be missing from the SDK, that is SDK work, not a
raw-HTTP route.** An approver ending a lease and an approver withdrawing an approval go
through the SDK (`leases().end()` and `approvals().revoke()`) for the same reason.

## Error shape

`bit-pam/src/abstractions/access-rule.ts` re-exports the SDK's `AccessRuleError`, a flat shape
(`{ name: "AccessRuleError", variant, message }`) following the wasm-bindgen error convention, and
pairs it with a LOCAL structural guard, because the SDK's own `isAccessRuleError` is a runtime wasm
import and `abstractions/` stays type-only (see "`export type` matters" below). Use
`accessRuleErrorMessage()` / `isAccessRuleNotFound()` to interpret it; never treat it as
`ErrorResponse`. The SDK splits its own failures per client: `AccessRequestError`
(request/activate/cancel), `ApprovalError` (decide/revoke) and `AccessLeaseError` (read/extend/end).
`bit-pam/src/abstractions/access-lease.ts` unions them as `LeasingError`, detected through the
injectable `LeasingErrorService` seam so consumers never import the wasm guards. All three carry an
`Api` variant holding the server's message. That variant's payload is the whole serialized response,
so `bit-pam/src/abstractions/api-error.ts` owns the one `apiErrorBodyMessage()` decode of the
`ErrorResponseModel` body. Use it rather than re-parsing; what a miss means (generic copy, or the
raw string) stays with the caller.

`bit-pam/src/helpers/pam-license-error.ts` owns the one copy of the server's licensing refusal
(`PamLicenseGuard.UnlicensedMessage`), which all three acquiring paths throw. The submit and
activate catalogs and the extend handler all match through it rather than spelling the sentence
again. They match only its FIRST sentence, so the "ask your admin" half can be reworded server-side
without degrading three surfaces to generic copy. Note the two surfaces with no licensing block of
their own, the My requests tab and the shared request dialog, reach it only through that toast,
since they offer Start off a request row with no cipher in hand.

A rejected access-request submit is interpreted by `bit-pam/src/helpers/request-access-error.ts`.
Three of the server's messages mean the caller already has what they asked for; those are reconciled
(close the form, re-read the state) rather than surfaced as errors. The licensing refusal, and the
condition denials the automatic path throws, show activation's localized strings (`refused`) rather
than the server's English.

That file carries TWO catalogs, and the split is deliberate. `REQUEST_ACCESS_SERVER_ERRORS`
holds the sentences `SubmitAccessRequestCommand` throws; `REQUEST_ACCESS_SDK_ERRORS` holds the
ones the SDK raises locally, before the wire, which reach `.message` verbatim because
`AccessRequestError::Validation` is `#[error(transparent)]`. The two are NOT kept in step: an
elapsed window is "The end date must be in the future." from the server and "The requested
window has already ended." from the SDK. They were once assumed identical, so only the SDK's
spelling was listed and every server-side refusal fell through to the generic toast
(PM-42592). A condition refused on both sides needs an entry in both catalogs; the literal
sentences are pinned in `request-access-error.spec.ts` rather than compared against themselves,
so drift fails a test instead of degrading the copy silently.

The two `*ExceedsMax` refusals are NOT catalog entries: the server interpolates its
`EffectiveMax` into them, so no fixed sentence matches more than one rule. `EXCEEDS_MAX_PATTERN`
captures the noun and the maximum instead, and also matches the SDK's local window refusal, which
has no full stop. The window path re-renders through
`requestAccessModalWindowExceedsMax`; the duration path has no such string and echoes the server.
Keep the noun: the automatic path shows no window, so the two cannot share wording.

## `export type` matters

`bit-pam/src/abstractions/access-rule.ts` and `access-lease.ts` re-export SDK shapes
using `export type` (not `export`), type-only and erased at compile time, so jest never
resolves the wasm SDK package when running `bit-pam`'s unit tests. Keep new
re-exports of SDK shapes type-only for the same reason.

## Status spelling follows the SDK

`canceled`, one L: in code, in i18n keys (`pamStatusCanceled`), everywhere. The SDK's own
`TryFrom` conversions normalise incoming wire values onto these spellings, so the module
never sees the other form.

## Activation is not a status

`AccessRequestStatus` has no `activated` value. An activated request stays `approved` and is
recognised by the `producedLeaseId` it minted, with `producedLeaseStatus` carrying that lease's
state. Anything separating "approved, still to start" from "already running" must test
`producedLeaseId` rather than the status. That is what keeps the nav badge, the Pending list and
the Start/Cancel actions off a grant the requester has already activated.

`AccessLeaseStatus` carries a distinct `canceled` (the requester ended their own lease) next to
`revoked` (an operator did), and `historyDisplayStatus` reads the label straight off
`producedLeaseStatus`; it does not scan the decision log. Optimistic patches must therefore write
the matching one: the holder's own `endLease` writes `canceled`, an approver's `revokeLease` writes
`revoked`. `AccessLeaseView` additionally carries `termination: AccessLeaseTermination | undefined`,
which spells out which happened and when; the row builders have no need for it, since
`producedLeaseStatus` already rides on the request.

## Refresh model

`cipher_access_state()` and the list reads are one-shot, so nothing re-reads on its own.
Two services drive almost every refresh:

- `AccessEventService`, the server's pushes for the active user, filtered to bare ticks:
  `accessChanged$` (`RefreshAccessRequest`) and `approverInboxChanged$`
  (`RefreshApproverInbox`, sent to everyone who can Manage the request's collection).
- `AccessRefreshService`, which merges `accessChanged$` with this client's own mutations and
  fans it out per cipher, so the cipher-view banner and `PamRevealedCipherService` react to a
  local change and a remote one through exactly the same path.

The one exception: `PamRevealedCipherService` listens for `SyncCipherUpdate` itself and reads a
held view again. During a lease, core sync keeps the stored restricted copy on that push, so
neither service above carries the edit. The extension's `PamLeaseRefreshService` does the same for
its held copies.

Page-level services reload on these streams. `MyAccessService` listens on
`AccessRefreshService.accessChanged$()`, not the bare push, so a cancel, start or end made
elsewhere in this client (the request dialog, the vault) updates its tabs and counts even when the
push is missed. It skips its own announcements, since each of its mutations already patched or
reloaded the state. `ApproverInboxService` subscribes to both pushes directly.

**Use `concatMap`, not `switchMap`**: two refreshes arriving together must not interleave their
loads and leave several subjects describing different moments. `AccessRequestDetailService` reads
one request, so it re-fetches with `switchMap` on the `:id` and `accessChanged$`.

### A lease running out

**Neither service fires when a lease reaches its `notAfter`**: no mutation here, and on the server
nothing happened at all. Left to them, an item open across its own expiry keeps the credential
revealed until a reload (PM-41837). With no event to wait for, every reader of `activeLease` goes
through `liveActiveLease(state, nowMs)` (`bit-pam/src/helpers/lease-liveness.ts`), which drops a
lapsed lease whatever the response said and fails closed on an unparseable `notAfter`.

Something has to move that clock. **Use one of the two that already tick; do not add a third.**
The cipher-view banner owns a 1-second interval for its countdown, live exactly while there is an
active lease, so its clamp is one `computed`. `ItemDetailsStateBadgeComponent`,
`PamRevealedCipherService` and `VaultRowAccessActionsService` take a single tick off
`AccessBadgeTickerService.ticks$`, the shared clock the badges run on, and only while the state
they hold has something left to lapse.

**A lapse is a cue to ask again, not proof the lease ended.** It may have been extended on another
device, and no push need ever reach this tab (PAM-152). So every surface that caches a state
re-reads it when it lapses, through `rereadOnLapse` (`bit-pam/src/helpers/lease-liveness.ts`), and
judges the answer with `liveActiveLease` again. A server whose clock trails still hands back the
old `notAfter`, so the item still locks; only a genuinely later end keeps it open. "Lapses" also
covers a pending or approved request's `leaseNotAfter`: the server drops the request once its
window closes, but announces nothing, so without that re-read the row and the dialog keep showing
Pending or Start access (PAM-445). A request has no local clamp, so `nextRereadMs` retries a
trailing server for a bounded time (see its constants) rather than once.

Both tick OUTSIDE the Angular zone, or NgZone never settles and `whenStable()` hangs for every
host embedding a gated item. Signals carry out of it, so the banner and the pill need nothing
more; `PamRevealedCipherService` re-enters explicitly, because the re-lock writes plain component fields on
`vault-item-dialog.component.ts`.

`badgeState` is NOT clamped: only the SDK ranks it, so a lapsed `active` badge falls to
`AccessStateBadgeComponent`'s `remainingMs <= 0` recipe. The vault row has no clamp either, but
its list re-reads: `MyAccessRequestsService` reads again on `AccessRefreshService`, and when the
next window or lease that gives a badge ends, off the same shared ticker.

## OSS seams

PAM reaches non-commercial code only through injection tokens, each injected
`{ optional: true }` on the OSS side so an unprovided token is inert. `provide-pam.ts`
binds them all. In `libs/vault`: `CIPHER_VIEW_BANNER`, `ITEM_DETAILS_BADGE`,
`VAULT_ITEM_FILTER` and `VAULT_ITEM_COLUMN` (the vault table's "Controlled access" chip and
column, over the same state reads),
`SHARED_FOLDER_DECORATION` (the lock after a governed shared folder's name), and
`REVEALABLE_CIPHERS` (the ciphers under a live lease, so the vault-row menu offers what a
reveal allows before the item is opened). In `apps/web`:
`VAULT_ROW_LEASE_BADGE` (one badge component for both cipher and collection rows;
collection rows show the "Privileged" pill straight off the collection's server-derived
`hasEnabledAccessRule`), `VAULT_FILTER_GATED_COLLECTION_INDICATOR` (the lock glyph on a
governed collection in the vault's Filters sidebar, reading that same
`hasEnabledAccessRule` off the sidebar's own collection node; `VaultFilterService`
carries it onto the copy `buildCollectionTree` makes through `new CollectionView(...)`,
whose field initializer would otherwise reset it to `false`),
`VAULT_GATED_COLLECTION_BANNER` (the notice above the item list naming that same
restriction while a governed collection is the active filter, off that same
`hasEnabledAccessRule`), `COLLECTION_ACCESS_RULE_CALLOUT`, `PamNavBadgeService`,
`VaultRowAccessActionsService` (the vault-row menu's cancel-request entry), `PAM_ROUTES` (the
lazy loader for the user-scoped pages), and
`PAM_ORG_ADMIN_ROUTE` (the `pam` path under `/organizations/{id}`, so the Admin Console's
redirect guard can land a member who holds only one of the PAM permissions; see "Routing and
DI").
Add a seam rather than importing PAM from OSS code.

`RevealedCipherService` (`libs/common`, Vault's) is the exception to `{ optional: true }`: Vault
and Tools code inject it unconditionally, so `jslib-services`, the browser background and the CLI
bind `NoopRevealedCipherService`, and `provide-pam.ts` overrides it with `PamRevealedCipherService`.

## Routing and DI

`pam-routing.module.ts` (admin console) guards every route with
`canAccessFeature(FeatureFlag.Pam)`; `access-rules` additionally requires
`organizationPermissionsGuard((org) => org.canManageAccessRules)`, `audit`
`organizationPermissionsGuard((org) => org.usePam && org.canAccessEventLogs && !org.isProviderUser)`,
`rotation` both `canAccessFeature(FeatureFlag.PamAccessConnector)` and
`organizationPermissionsGuard((org) => org.canManageRotation)`, and `overview` both
`canAccessFeature(FeatureFlag.PamGovernanceCoverage)` and
`organizationPermissionsGuard((org) => org.canAccessCoverage)`.

Routed edit pages take `canDeactivate: [unsavedChangesDialogGuard]` (`unsaved-changes.guard.ts`)
and implement `HasUnsavedChangesDialog`: `unsavedChanges()` returns `false`, `true` for the
default discard dialog, or options overriding it. Cancel just navigates and lets the guard ask.
The guard stands down on lock and logout.

**The rotation fleet is a third authority, separate from rule authorship. Do not reuse
`canManageAccessRules` for it.** `canManageRotation` is Admin/Owner, or a Custom member
holding `ManageRotation`, mirroring the server's `ManageAccessConnectorRequirement`.
`ManageAccessRules` is authority over who may lease a credential, not over the connectors that
rewrite it at the target system, so a Custom member holding only the rule permission who reaches
`rotation/` gets a 403 from every request the page makes.

**Authoring a rule and deciding a request against it are separate authorities. Do not
collapse them into one check.** `canManageAccessRules` (Admin/Owner, or a Custom member
holding `ManageAccessRules`) gates the rules admin UI and nothing else; the approver surfaces
gate on Manage over a collection
(`hasApprovalPrivileges` / `ApprovalPrivilegeService`), mirroring the server's `ApproverCollectionAccessQuery`, which is
what actually authorizes the inbox read and the decision. Reusing the rules permission as a
proxy for "is an approver" locks every non-admin collection manager out of an inbox the
server would have served them.

**Holding `ManageAccessRules` or `ManageRotation` alone has to be enough to enter the Admin
Console.** No other `canAccessXTab` predicate implies either PAM surface, so `canAccessOrgAdmin`
gained `canAccessAccessRulesTab` and `canAccessRotationTab` arms and `getOrganizationRoute` a
matching landing arm; without them, the org route's guard bounces such a member to `/` and they
never see the nav item. The landing arm reads `PAM_ORG_ADMIN_ROUTE` rather than hardcoding `pam`,
because OSS builds do not mount these pages, which is why `organizationRedirectGuard` runs its
callback inside an injection context.

That lands them on `pam` itself, which is not a page: `pam-landing-route.ts` picks the section
from there, in the side nav's order except for Coverage (see below), and the index route
runs it through `pamLandingGuard` (`pam-landing.guard.ts`), a thin wrapper over the same
`organizationRedirectGuard`. It replaced a static redirect to `access-rules`, which sent every
member to the one section only the rule permission opens.

Coverage ("Overview" in the nav) is first in the side nav but LAST in `pamLandingRoute`, on purpose: leading with
it would send every member to Coverage rather than to the section they use most. As the last arm it
catches only a member who can open nothing else (`AccessReports` alone). `pamLandingRoute` is
synchronous and cannot read a feature flag, so `pamLandingGuard` reads `PamGovernanceCoverage` and
passes it in; with the flag off that member lands back in the console, not on a page the route's
own flag guard would refuse. The wrapper and the `coverageEnabled` argument go with the flag.

`access-requests/access-requests-routing.module.ts` (user-scoped) additionally guards the
`approvals` tab with `canViewApprovalsGuard`, which redirects a non-approver to
`my-requests` rather than blocking. Mounting these modules and calling `providePam()` from
`app.module.ts` happen elsewhere.
