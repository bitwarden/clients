/** Where `bw-access` lives, as the main process sees it. Holds paths only, never vault data. */
export type AgentClientSetup =
  /** The Mac App Store build removes `bw-access` (scripts/after-pack.js). */
  | { status: "unsupported" }
  | {
      status: "found" | "notFound";
      /** Absolute path to `bw-access` next to the app binary. */
      path: string;
      windows: boolean;
      /** `BITWARDEN_ACCESS_SOCK`, only when set (debug builds) and only on Unix. */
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
  build: (setup: LocatedSetup) => string;
};

const SOCKET_ENV = "BITWARDEN_ACCESS_SOCK";
const SERVER_NAME = "bitwarden";

const quoteFor = (setup: LocatedSetup) => (setup.windows ? quotePowerShell : quotePosix);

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
    build: (setup) => {
      const quote = quoteFor(setup);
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
    build: (setup) => {
      const quote = quoteFor(setup);
      const env = setup.socketPath ? ["--env", quote(`${SOCKET_ENV}=${setup.socketPath}`)] : [];
      return ["codex mcp add", SERVER_NAME, ...env, "--", quote(setup.path), "mcp"].join(" ");
    },
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    kind: "command",
    build: (setup) => {
      const quote = quoteFor(setup);
      const env = setup.socketPath ? ["-e", quote(`${SOCKET_ENV}=${setup.socketPath}`)] : [];
      // Gemini defaults to project scope; `-s user` makes it available everywhere.
      return ["gemini mcp add -s user", ...env, SERVER_NAME, quote(setup.path), "mcp"].join(" ");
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
