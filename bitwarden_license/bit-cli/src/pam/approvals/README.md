# bw privileged-controls approval

The approver's side of Privileged Controls. Follows the conventions in [`../README.md`](../README.md).

Follows the web, which hides Approvals from anyone who is not an approver. An approver is a member of an organization that uses PAM, who is not a provider user, and who either can edit all items in the organization (an owner or admin, but only where the organization gives them access to all collection items) or has Manage on at least one of its collections. Being an admin is not enough on its own. It is evaluated across all of the user's organizations, and no command takes `--organizationid`.

Every command checks this first and makes no SDK call for a non-approver. It prints `You are not an approver. Approving requests needs Manage on a governed collection, or the ability to edit all items in the organization.` and fails, instead of showing an empty inbox. The check reads the synced vault (organizations and decrypted collections, including each collection's `manage` flag), so run `bw sync` after a role or collection permission changes. No command is gated on `canManageAccessRules` or any other admin permission.

| Command                                                                          | SDK call                    | Notes                                                                     |
| -------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------- |
| `bw privileged-controls approval inbox [--names]`                                | `approvals().list_inbox`    | Rows whose `leaseNotAfter` is in the past are dropped.                    |
| `bw privileged-controls approval history [--names]`                              | `approvals().list_history`  | Reads every page (100 rows each, at most 20 pages), newest first.         |
| `bw privileged-controls approval approve <requestId> [--comment <text>]`         | `approvals().decide`        | The comment is optional.                                                  |
| `bw privileged-controls approval deny <requestId> --comment <text>`              | `approvals().decide`        | The comment is required, and checked locally to be not blank.             |
| `bw privileged-controls approval withdraw <requestId> --reason <text> --yes`     | `approvals().revoke`        | Only an approved request that was not started. The reason is required.    |
| `bw privileged-controls approval revoke-lease <leaseId> [--reason <text>] --yes` | `leases().end`              | Called directly through `PamSdkService`; no import from the leases group. |
| `bw privileged-controls approval managed-leases [--names]`                       | `approvals().list_approved` | Live leases only.                                                         |

## Behaviors

- The approver check mirrors `hasApprovalPrivileges` in `bit-web/src/app/pam/approvals/approval-privileges.ts`; `hasApproverPrivileges` in `bit-common/src/pam/approvals/approver-privileges.ts` must stay identical to it.
- Self-approval is refused by the server. The refusal is shown as a catalog message or its HTTP status.
- `decide` returns a partial view, so only `id`, `status`, `resolvedAt` and `verdict` are printed.
- A 409 "already resolved" or "window ended" on `decide` or `withdraw` is a non-fatal notice (exit 0, `action` is `already-resolved` or `window-ended`).
- `withdraw` calls `approvals().revoke`, as the web does. The server records it as the approver's denial and shows the reason to the requester. `--reason`, `--reasonfile` and `--reasonstdin` are accepted, and one is required.
- `approve` and `deny` take the comment with `--comment` only, which puts it in shell history. See the open question in the PR.
- There is no bulk approve-all.
- `managed-leases` has no SDK call of its own, because the SDK has no organization-wide lease list. It reads `producedLeaseId`, `producedLeaseStatus` and `producedLeaseNotAfter` from the approved requests, so it covers only requests the caller can manage. `liveness` is `live` when the status is `active` and the window is open, and only live leases are listed.
- Decision comments and revoke reasons are sent to the server and never logged or printed. Inbox and history rows carry ids, states and ISO timestamps, plus `requesterName` (the name, else the email), `requesterEmail` and `reason`, because the web vault shows an approver the same. These three are untrusted free text, so they are run through `sanitizeUntrusted` (200 characters for the name and email, 1000 for the reason) and are omitted when absent. They are never logged and appear in no other response. A decision comment is never written.

## bw serve

Not wired yet. `approval-actions.ts` holds the logic a route will share with the commands.

## Code

- `bit-common/src/pam/approvals/approver-privileges.ts` and `approver-privilege.service.ts`: the approver predicate and the reader of the synced inputs. `bit-cli/src/pam/approvals/approver-guard.ts` turns a failed check into the refusal.
- `bit-common/src/pam/approvals/approvals.service.ts`: `ApprovalsService`, the row mapping, `deriveManagedLeases` and `settledOutcome`.
- `bit-cli/src/pam/approvals/`: `approvals.program.ts` (commands), `approval-actions.ts` (the mutating verbs' logic), `approval.response.ts`.
