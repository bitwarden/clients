# Agent access

Programs on this machine ask the running desktop app for a vault login over a local
socket. A human approves every request in a Bitwarden dialog.

The feature is a machine-wide setting, not a per-account one: **Settings > Integrations > Agent
access > Enable agent access** (the full-page Settings behind the `VFO1Foundation` flag; the legacy
settings dialog has no agent access controls). The prompt behavior (every time, or remember until the vault is
locked) is stored per user.

```text
client ──socket──▶ listener ──▶ Router ──▶ Answerer (napi) ──▶ main broker ──▶ AgentRequestGate ──▶ dialog
          (peer pid → requester walk)        one timeout budget
```

- `protocol` — wire v1. Payloads mirror Agent Access §5 (`CredentialQuery`, `CredentialData`).
- `requester` — names the app: walks up from the peer pid past shells and our own CLI to the
  first valid Developer ID signer (macOS); elsewhere, the first non-transparent process.
- `router` — one `Answerer`, one budget.
- `server` — Unix socket (0600, never steals a live socket, same-uid peers only) or named pipe
  (per-user name and DACL, first instance, no remote clients; clients check the server's user).

## Transport

- Unix: `~/.bitwarden-access.sock`; Flatpak, Snap and the App Store build bind under their own
  data dir, and clients look there too. `BITWARDEN_ACCESS_SOCK` overrides it.
- Windows: `\\.\pipe\bitwarden-access-<user SID>`.
- The App Store build doesn't ship `bw-access`: its sandbox would confine `run`'s commands.

## Wire v1

One JSON line in, one out, then the connection closes.

```jsonc
{"v":1,"type":"credential-request","requestId":"8f2c","query":{"domain":"github.com"},"purpose":{"command":"gh pr create --fill","env":{"GH_TOKEN":"password"}}}
{"v":1,"type":"credential-response","requestId":"8f2c","status":"approved","credential":{"username":"…","password":"…","totp":"…","credentialId":"…"}}
```

- `query` is `{"domain"}`, `{"id"}` or `{"search"}`.
- `status` is `approved | denied | notFound | locked | timeout | error | disabled | refused`.
  `disabled` means the user turned off what the request needs in the app's settings. `refused`
  means the requester may not have the login, whatever the user says, and carries an `error`
  that says why.
- `purpose` (`command`, `env`, `fields`) is client-reported and required: a credential request
  with no `purpose.env` is answered with the one-line error `protocol::RUN_ONLY`, before the app
  is asked. There is no way to ask for a login's values to be returned for the requester to use;
  `env` names the variables a command will get, and the app answers `refused` unless the peer is
  the bundled `bw-access`. `command` and `env` are display-only. `fields` (`username`, `password`,
  `totp`) narrows what the app releases and is listed in the dialog; leave it out to ask for
  every field. `notes` is never sent.

### Operations

An operation asks the app to do something in the vault by name, instead of releasing a login. The
transport is generic: it checks the envelope and the app does the rest.

```jsonc
{"v":1,"type":"operation","requestId":"3a91","op":"status","args":{}}
{"v":1,"type":"operation-response","requestId":"3a91","status":"approved","result":"{\"locked\":false,\"lastSync\":null}"}
```

- `op` is 1 to 64 characters of `a-z`, `0-9` and `_`, and must be in the operations the build
  lists (`protocol::OPERATIONS`). Otherwise the one-line error response is `invalid operation
  name` or `unknown operation`. The app, not this crate, validates `args` for each operation.
- `args` is a JSON object and defaults to `{}`. Anything else is `malformed request`. Its `Debug`
  output shows the keys only, because it can hold values a model supplied.
- `result` is JSON text, sent only with `approved`. It never carries a secret value; the app builds
  it from an allowlist. A result that is not JSON becomes `error`. A result over `MAX_RESULT_LEN`
  (256 KiB) is replaced by `{"truncated":true}`, because cutting JSON short would break it.
  Operations that list things page their output to stay under that.
- A refusal carries no `result`. `error`, when present, is a fixed string that never contains
  vault data.
- An app that predates operations answers `malformed request`, which `bw-access` turns into "update
  the Bitwarden desktop app". The protocol version stays 1: the change only adds a request kind.
- Budget: operations share the router's 60 second budget, which covers an unlock wait, approval and
  execution. The app begins a write only while enough of the request's deadline remains for its
  server call, and otherwise answers `timeout` having written nothing. A server call slower than
  that reserve can still finish after the client has been told `timeout`, and its result is
  dropped. Edits and restores converge when repeated. Creates, moves and deletes do not, so after
  a `timeout` for one, check the vault before repeating it.
- Operations that need no approval (`status`, `lock`) are answered while the vault is locked, ahead
  of any open dialog. `sync` and `unlock` wait for the user to unlock the vault, and `sync` answers
  `rateLimited` at once, without that wait, when one ran in the last 30 seconds.
- `lock` answers before it locks. The renderer sends the reply through the main process and only
  then locks, because locking the only unlocked account reloads the renderer. The main process
  resolves the pending request while handling that reply, so the reload cannot drop it. Manual
  check: with one account unlocked, call `lock` from an MCP client and confirm the tool result
  arrives while the lock screen appears.
- Unlock waits that time out are not counted by the denial limiter, so a looping agent can bring
  the window to the front repeatedly, up to the in-flight cap. Counting them would block an agent
  whose only fault is that the user was away.

## Client

`bw-access` (`../bw_access`) ships next to the app. Exit codes: 0 approved, 2 denied, 3 not found,
4 error.

```console
$ bw-access run --domain github.com --env GH_TOKEN=password -- gh pr create --fill
$ claude mcp add --transport stdio --scope user bitwarden -- '/path/to/bw-access' mcp
$ codex mcp add bitwarden -- '/path/to/bw-access' mcp
```

`run` is the only way to use a login's password or verification code: `bw-access` puts them in
the command's environment and redacts them from its output, and prints nothing else. A request
sent straight to the socket gets `refused`, or an error when it names no `env`.

`mcp` is a stdio MCP server (newline-delimited JSON-RPC, protocol 2024-11-05 to 2025-11-25). A
static table in `bw_access/src/mcp.rs` lists its tools with their schemas and read-only,
destructive and idempotent hints, and drives both `tools/list` and dispatch:

- `run_with_credential` (`run`, output captured, 1 MiB per stream)
- Session: `status`, `lock`, `sync`, `unlock`. They open no approval dialog; `sync` and `unlock`
  wait for the user to unlock the app. `lock` returns `{locked: true}` (with `loggedOut: true`
  when no account is signed in; `error` when the account cannot lock, since locking it would log
  the user out).
- Everything else is listed in the table below and opens a dialog every time it is called.

No tool result carries a secret value. As a second check, `mcp` withholds any operation result with
a secret-named key (`password`, `totp`, `notes`, `fields`, `accessUrl`, `key`, `privateKey`,
`cardNumber`, `code`, `ssn`) at any depth; the app's own allowlist is the primary control. Closing
stdin exits and kills commands still running.

### Parity with bitwarden/mcp-server

Every upstream tool that works on the user's own vault is accounted for, in a snapshot test in `bw_access/src/mcp.rs` that also
checks this table. Status is one of:

- `shipped`: same tool name, arguments and behavior.
- `narrowed`: same tool name, with a documented difference in arguments or behavior.
- `redacted`: shipped without secret values or file paths; the arguments may differ too, as the
  table says.
- `refused`: never shipped.
- `deferred`: a documented follow-up.

Tiers are settings under **What agents can do**. Write, delete and Sends are off by default, and a
tool in an off tier answers `disabled`. Read is off by default too, but a read tool is never
refused: while the switch is off each read asks the user in the approval dialog, and while it is
on any requester can read without a dialog. An item that asks for the master password still
prompts.

| Tool | Tier | Status | Difference from upstream |
| --- | --- | --- | --- |
| `lock`, `sync` | session | shipped | None. |
| `status` | session | narrowed | Same name and no arguments, but it answers with the lock state and the last sync time, which differs from the upstream result. |
| `unlock` | session | narrowed | Same (no) arguments. It never opens a password prompt: the app comes forward, the user unlocks it there, and the call waits for that. |
| `list` | read | narrowed | Missing: none known. Added: `offset`. Items are summaries, 25 to a page, with no secret values. |
| `get` | read | redacted | Missing: `object` values `password`, `totp`, `notes`, `attachment`, and the arguments `itemid` and `output`. Added: none. An item is found by its id only, not by a name, and `get` of an item opens a dialog. |
| `generate` | read | redacted | Missing: none. Added: none. It describes the policy and strength and returns no value. |
| `create_item`, `edit_item` | write | redacted | Missing: none known. Added: `generatePassword`, `reprompt`. A password may be supplied (masked in the dialog, never echoed). Returns a summary, not the item. |
| `restore`, `move`, `edit_item_collections` | write | redacted | Missing: none. Added: none. Summary results. Editing collections warns when it reduces access. |
| `create_folder`, `edit_folder` | write | shipped | None. |
| `delete` | delete | narrowed | Missing: `object` value `attachment`. `permanent` is accepted only as `false`. Items go to the trash. |
| `list_send`, `get_send` | sends | redacted | Missing: none. Added: none. Text, notes, password and link never come back. |
| `create_text_send`, `edit_send` | sends | redacted | Missing: none. Added: none. Text, notes, password and link never come back. `create_text_send` shows the link to the user in a dialog with a copy button. |
| `remove_send_password`, `delete_send` | sends | shipped | None. |
| `create_attachment`, `create_file_send` | | refused | A file path chosen by a model could read any file the app can. |
| `confirm`, `device_approval_*` (5 tools) | | deferred | Each needs its own approval flow. |

Item names, folder names, Send names and every other string in a result are untrusted data. The
server's `instructions` tell the model to treat them that way, and the desktop app sanitizes them
before they reach the dialog or the result.

## Connecting an agent

With agent access on, a **Connect an agent** row appears directly under the switch, like the SSH
agent's setup row. Its **Set up** button shows a ready-to-copy snippet that registers `bw-access
mcp` with an agent. The app never edits an agent's config; the user runs the command. The row, the
prompt behavior select and the switch are all settings-search entries.

- An agent toggle picks Claude Code (the default) or Codex, and the section shows one snippet at a
  time for the selected agent, with a copy button.
- Claude Code gets `claude mcp add`. Codex adds a second toggle: **Command** (the default,
  `codex mcp add`) or **Config file** (a `[mcp_servers.bitwarden]` block for `config.toml`).
  Switching agents returns to the command.
- The instructions are inline in the row (a collapsible disclosure), not a dialog. The row hides
  itself while the switch is off and looks the client path up the first time it is on.
- The main process (`agentaccess.clientsetup`) resolves the path as `bw-access[.exe]` next to the
  app binary and checks that the file exists. If it is missing, the section shows the expected path
  instead of a command.
- In an unpackaged run the app binary is Electron's, so `npm run debug:electron` sets
  `BITWARDEN_ACCESS_BIN` to the built `desktop_native/dist/bw-access.<platform>-<arch>` when that
  file exists, and the main process uses it. A packaged app ignores the variable. Without a built
  binary the section reports "not found".
- Paths are single-quoted: POSIX quoting on macOS and Linux, PowerShell quoting on Windows.
- When `BITWARDEN_ACCESS_SOCK` is set (debug runs), the commands pass it with `--env` so the agent
  reaches the debug socket. Windows ignores it: the pipe name is fixed.
- The Mac App Store build doesn't ship `bw-access`, so the section explains that instead.
