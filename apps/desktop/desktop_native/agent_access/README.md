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
- `status` is `approved | denied | notFound | locked | timeout | error`.
- `purpose` (`command`, `env`, `fields`) is client-reported. `command` and `env` are display-only,
  and `env` is shown only when the peer is the bundled `bw-access`. `fields` (`username`,
  `password`, `totp`) narrows what the app releases and is listed in the dialog; leave it out to
  ask for every field. `notes` is never sent.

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

`mcp` is a stdio MCP server (newline-delimited JSON-RPC, protocol 2024-11-05 to 2025-11-25) with
one tool, `run_with_credential` (`run`, output captured, 1 MiB per stream). No tool result carries
a secret value. Closing stdin exits and kills commands still running.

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
