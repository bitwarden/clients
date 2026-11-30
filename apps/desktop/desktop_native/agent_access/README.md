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
{"v":1,"type":"credential-request","requestId":"8f2c","query":{"domain":"github.com"},"purpose":{"command":"gh pr create --fill"}}
{"v":1,"type":"credential-response","requestId":"8f2c","status":"approved","credential":{"username":"…","password":"…","totp":"…","uri":"…","credentialId":"…"}}
```

- `query` is `{"domain"}`, `{"id"}` or `{"search"}`.
- `status` is `approved | denied | notFound | locked | timeout | error | disabled`. `disabled`
  means the user turned off what the request needs in the app's settings.
- `purpose` (`command`, `env`, `fields`) is client-reported. `command` and `env` are display-only,
  and `env` is shown only when the peer is the bundled `bw-access`. `fields` (`username`,
  `password`, `totp`) narrows what the app releases and is listed in the dialog; leave it out to
  ask for every field. `notes` is never sent.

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
$ bw-access get --domain github.com --field password
$ bw-access run --domain github.com --env GH_TOKEN=password -- gh pr create --fill
$ claude mcp add --transport stdio --scope user bitwarden -- '/path/to/bw-access' mcp
$ codex mcp add bitwarden -- '/path/to/bw-access' mcp
$ printf '%s\n' '{"v":1,"type":"credential-request","requestId":"1","query":{"domain":"github.com"}}' \
    | nc -U ~/.bitwarden-access.sock
```

`run` redacts the released secrets from the command's output.

`mcp` is a stdio MCP server (newline-delimited JSON-RPC, protocol 2024-11-05 to 2025-11-25). A
static table in `bw_access/src/mcp.rs` lists its tools with their schemas and read-only,
destructive and idempotent hints, and drives both `tools/list` and dispatch:

- `run_with_credential` (`run`, output captured, 1 MiB per stream)
- `status`, an operation that reports `{locked, lastSync}` and opens no dialog
- `lock`, which locks the vault and opens no dialog and returns `{locked: true}` (with
  `loggedOut: true` when no account is signed in; `error` when the account cannot lock, since
  locking it would log the user out); `sync`, which forces a full sync, and `unlock`,
  which waits for the user to unlock the app; neither opens an approval dialog

No tool result carries a secret value. As a second check, `mcp` withholds any operation result with
a secret-named key (`password`, `totp`, `notes`, `fields`, `accessUrl`, `key`, `privateKey`,
`cardNumber`, `code`, `ssn`) at any depth; the app's own allowlist is the primary control. Closing
stdin exits and kills commands still running.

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
