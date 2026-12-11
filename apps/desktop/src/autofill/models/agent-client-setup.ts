/** Where `bw-access` lives, as the main process sees it. Holds paths only, never vault data. */
export type AgentClientSetup =
  /**
   * Setup cannot be offered for this install. `macAppStore` is the Mac App Store build, which does
   * not have `bw-access`. `unstablePath` is an install whose app binary is in a temporary,
   * versioned or sandboxed location (AppImage, Snap, Flatpak), so a path written into an agent's
   * config would stop working.
   */
  | { status: "unsupported"; reason: "macAppStore" | "unstablePath" }
  | {
      status: "found" | "notFound";
      /** Absolute path where `bw-access` is expected, next to the app binary. */
      path: string;
      windows: boolean;
      /** `BITWARDEN_ACCESS_SOCK`, only when set, only on Unix and only in an unpackaged run. */
      socketPath?: string;
    };

type LocatedSetup = Extract<AgentClientSetup, { path: string }>;

/**
 * One agent in the picker. Product names are not translated, so they use `name`. An entry that is
 * not a product, such as the generic one, uses `nameKey` to point at a translated label. To
 * support another agent, add an entry to {@link AGENT_CLIENTS}; the dialog renders from this list.
 */
export type AgentClient = {
  id: string;
  /** Product name, shown as is. */
  name?: string;
  /** Message key for a label that is not a product name. */
  nameKey?: string;
  /** A terminal command to run, or a block of JSON to add to the agent's config file. */
  kind: "command" | "config";
  /** For `config`, the file the block goes in. Product-specific path, not translated. */
  file?: string;
  /** Text for the shell the user runs it in; a `config` block ignores `shell`. */
  build: (setup: LocatedSetup, shell?: AgentShell) => string;
};

/** The shells a command can be written for. Windows users may be in either of the first two. */
export type AgentShell = "posix" | "powershell" | "cmd";

/** The shells to offer a command for, in the order to show them. */
export function agentShells(setup: { windows: boolean }): readonly AgentShell[] {
  return setup.windows ? ["powershell", "cmd"] : ["posix"];
}

const SOCKET_ENV = "BITWARDEN_ACCESS_SOCK";
const SERVER_NAME = "bitwarden";

const quoters: Record<AgentShell, (value: string) => string> = {
  posix: quotePosix,
  powershell: quotePowerShell,
  cmd: quoteCmd,
};

const quoteFor = (setup: LocatedSetup, shell?: AgentShell) =>
  quoters[shell ?? agentShells(setup)[0]];

/**
 * The `mcpServers` block shared by Cursor and most other MCP clients, on a few lines: one for
 * the command, one for the args, and one for the env when it is set.
 */
function mcpServersJson(setup: LocatedSetup): string {
  const entries = [
    `  "command": ${JSON.stringify(setup.path)}`,
    `  "args": ["mcp"]`,
    ...(setup.socketPath
      ? [`  "env": { ${JSON.stringify(SOCKET_ENV)}: ${JSON.stringify(setup.socketPath)} }`]
      : []),
  ];
  return [`{ "mcpServers": { ${JSON.stringify(SERVER_NAME)}: {`, entries.join(",\n"), "} } }"].join(
    "\n",
  );
}

/**
 * Every entry registers `bw-access mcp` as a stdio MCP server. The user runs the command or edits
 * the file; Bitwarden writes nothing.
 */
export const AGENT_CLIENTS: readonly AgentClient[] = Object.freeze([
  {
    id: "claude-code",
    name: "Claude Code",
    kind: "command",
    build: (setup, shell) => {
      const quote = quoteFor(setup, shell);
      const env = setup.socketPath ? ["--env", quote(`${SOCKET_ENV}=${setup.socketPath}`)] : [];
      // `--env` takes several values, so another option must follow it before the server name.
      return [
        "claude mcp add",
        ...env,
        "--transport stdio --scope user",
        SERVER_NAME,
        "--",
        quote(setup.path),
        "mcp",
      ].join(" ");
    },
  },
  {
    id: "codex",
    name: "Codex",
    kind: "command",
    build: (setup, shell) => {
      const quote = quoteFor(setup, shell);
      const env = setup.socketPath ? ["--env", quote(`${SOCKET_ENV}=${setup.socketPath}`)] : [];
      return ["codex mcp add", SERVER_NAME, ...env, "--", quote(setup.path), "mcp"].join(" ");
    },
  },
  {
    id: "cursor",
    name: "Cursor",
    kind: "config",
    file: "~/.cursor/mcp.json",
    build: mcpServersJson,
  },
  {
    id: "other",
    nameKey: "agentAccessOtherAgentName",
    kind: "config",
    build: mcpServersJson,
  },
]);

/** Single quotes keep `$`, backticks and spaces literal in sh, bash, zsh and fish. */
function quotePosix(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** PowerShell single-quoted strings are literal; a quote inside is written twice. */
function quotePowerShell(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Command Prompt treats only double quotes as quotes. A Windows path cannot contain one, so
 * wrapping is enough. `%` is still expanded there, which a path hardly ever contains.
 */
function quoteCmd(value: string): string {
  return `"${value}"`;
}
