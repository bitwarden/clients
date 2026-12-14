# Native messaging test runner

> **Deprecated.** DuckDuckGo dropped support for the integration here
> https://github.com/duckduckgo/apple-browsers/pull/7877. We will drop support after a transition
> period.

Stands in for the DuckDuckGo browser: speaks the versioned native-messaging protocol to the desktop
app over stdio, through `desktop_proxy`.

```
runner ──stdio──▶ desktop_proxy ──IPC socket──▶ desktop main ──▶ renderer
```

This package is not part of the pnpm workspace and has its own lockfile. Install its dependencies
from this directory with:

```
pnpm install --ignore-workspace
```

Each command runs a handshake, then one request:

| Script               | Message                   |
| -------------------- | ------------------------- |
| `pnpm run handshake` | `bw-handshake`            |
| `pnpm run status`    | `bw-status`               |
| `pnpm run retrieve`  | `bw-credential-retrieval` |
| `pnpm run create`    | `bw-credential-create`    |
| `pnpm run update`    | `bw-credential-update`    |
| `pnpm run generate`  | `bw-generate-password`    |

The protocol it exercises has no other consumer. When the integration is removed, this package goes
with it.
