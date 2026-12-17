# bw privileged-controls rule

Access rule administration, mounted by `registerRules` as `bw privileged-controls rule`. Conventions are in [`../README.md`](../README.md).

| Command                                                                 | Needs                      | SDK                            |
| ----------------------------------------------------------------------- | -------------------------- | ------------------------------ |
| `list --organizationid <id> [--names]`                                  | any confirmed member       | `access_rules().list`          |
| `get <ruleId> --organizationid <id> [--names]`                          | any confirmed member       | `access_rules().get`           |
| `template`                                                              | feature flag only          | none                           |
| `create (<json>\|--file <path>) --organizationid <id>`                  | `canManageAccessRules`     | `access_rules().create`        |
| `update <ruleId> (<json>\|--file <path>) --organizationid <id> [--yes]` | `canManageAccessRules`     | `get`, `access_rules().update` |
| `enable <ruleId> --organizationid <id>`                                 | `canManageAccessRules`     | `get`, `set_enabled`           |
| `disable <ruleId> --organizationid <id> --yes`                          | `canManageAccessRules`     | `get`, `set_enabled`           |
| `delete <ruleId> --organizationid <id> --yes`                           | `canManageAccessRules`     | `get`, `delete`                |
| `validate-cidr <cidr...>`                                               | feature flag only, offline | `is_valid_cidr`                |

`canManageAccessRules` is Owner or Admin, or a custom role with `manageAccessRules`, in an organization that uses PAM and where the caller is not a provider user. Reads need no admin right, but every command that takes `--organizationid`, reads included, is refused before any SDK call when the organization is not one of yours ("Organization not found, or you are not a member of it.", which does not reveal whether it exists), does not use Privileged Controls ("This organization does not use Privileged Controls."), or the caller is a provider user. The server decides the rest.

## Request JSON

`create` and `update` take an `AccessRuleAddEditRequest` as JSON, or base64 of JSON as `bw create item` does, from the argument, `--file`, or standard input. `template` prints a valid one. These are checked before anything is sent, as the server checks them (`bit-common/src/pam/rules/access-rule-request.ts`):

- `name` 1 to 256 characters after trim (the trimmed name is sent); at most 10 conditions.
- `ip_allowlist` needs at least one CIDR, and every CIDR must pass the SDK's `is_valid_cidr`.
- Durations are whole seconds, positive and at most 365 days, sent exactly (no preset snapping). `defaultLeaseDurationSeconds` must not exceed `maxLeaseDurationSeconds`. `allowsExtensions` needs a positive `maxExtensionDurationSeconds`.
- `name`, `enabled`, `conditions`, `singleActiveLease`, `allowsExtensions` and `collections` must be stated, so an update never silently re-enables a rule or clears its collections. Unknown fields are refused.
- `collections` is the whole set the rule governs. It replaces the existing set.

A collection can have one rule. `create` and `update` check this against `rule list` and refuse locally; if the list cannot be read the server decides. A server refusal is mapped through the shared error catalog (not found, collections missing, foreign or already governed); text outside the catalog is reduced to its status.

## Disabling, updating and deleting

A disabled or deleted rule stops gating its collections, so their ciphers can be read without a lease. `disable` and `delete` need `--yes` and never prompt. So does an `update` that weakens governance: one that disables the rule (`"enabled": false`), leaves out a collection the rule governs (so `"collections": []` from the template clears them all), or removes or loosens a condition (a dropped human approval, a dropped allowlist, or an allowlist that admits a range the old one did not). Without `--yes` the refusal names the weakening and lists the collection ids that would stop being governed, and nothing is written. An update that only adds collections or conditions, or changes other fields such as the name or lease durations, needs no `--yes`. `update` reads the rule first, and an update identical to the stored rule writes nothing and reports no warning. After `disable`, `delete` and a weakening `update` the command prints a stderr warning listing the collection ids that stopped being governed; `delete` also lists them in `ungovernedCollectionIds`. `delete` reads the rule's collections before the delete. A collection that another path still exposes without a lease (for example through a direct collection grant) is not detected, because the published SDK has no bypass read yet. `enable` and `disable` do nothing when the rule is already in that state.

## Output

`pam-rule` is flat: ids, `requiresHumanApproval`, `ipAllowlist`, `collectionIds`, ISO dates. Names print only with `--names` (collection names need a vault decrypt, and gated items fall back to ids). The output is not the request shape; edit a copy of `template` to update.
