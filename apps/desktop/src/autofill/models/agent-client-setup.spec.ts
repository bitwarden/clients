import { AGENT_CLIENTS, AgentClientSetup, AgentShell, agentShells } from "./agent-client-setup";

describe("AGENT_CLIENTS", () => {
  const macPath = "/Applications/Bitwarden.app/Contents/MacOS/bw-access";
  type Found = Extract<AgentClientSetup, { path: string }>;
  const build = (id: string, setup: Found, shell?: AgentShell) =>
    AGENT_CLIENTS.find((c) => c.id === id)!.build(setup, shell);
  const mac: Found = { status: "found", path: macPath, windows: false };

  it("has unique ids and ends with the generic fallback", () => {
    const ids = AGENT_CLIENTS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[ids.length - 1]).toBe("other");
  });

  it("labels each entry with a product name or a translated key, and only the generic one uses a key", () => {
    for (const client of AGENT_CLIENTS) {
      expect(client.name != null || client.nameKey != null).toBe(true);
    }
    expect(AGENT_CLIENTS.filter((c) => c.nameKey != null).map((c) => c.id)).toEqual(["other"]);
  });

  it("registers bw-access as a user-scoped stdio server on macOS", () => {
    expect(build("claude-code", mac)).toBe(
      `claude mcp add --transport stdio --scope user bitwarden -- '${macPath}' mcp`,
    );
    expect(build("codex", mac)).toBe(`codex mcp add bitwarden -- '${macPath}' mcp`);
  });

  it("builds the mcpServers block for config based agents", () => {
    const expected = { mcpServers: { bitwarden: { command: macPath, args: ["mcp"] } } };

    expect(JSON.parse(build("cursor", mac))).toEqual(expected);
    expect(JSON.parse(build("other", mac))).toEqual(expected);
  });

  it("passes the socket override, with an option between --env and the name for Claude Code", () => {
    const setup: Found = {
      status: "found",
      path: "/opt/Bitwarden/bw-access",
      windows: false,
      socketPath: "/home/me/.debug/.bitwarden-access.sock",
    };

    expect(build("claude-code", setup)).toBe(
      "claude mcp add --env 'BITWARDEN_ACCESS_SOCK=/home/me/.debug/.bitwarden-access.sock' " +
        "--transport stdio --scope user bitwarden -- '/opt/Bitwarden/bw-access' mcp",
    );
    expect(build("codex", setup)).toBe(
      "codex mcp add bitwarden --env 'BITWARDEN_ACCESS_SOCK=/home/me/.debug/.bitwarden-access.sock' " +
        "-- '/opt/Bitwarden/bw-access' mcp",
    );
    expect(JSON.parse(build("cursor", setup)).mcpServers.bitwarden.env).toEqual({
      BITWARDEN_ACCESS_SOCK: "/home/me/.debug/.bitwarden-access.sock",
    });
  });

  it("keeps a POSIX path with quotes and dollars literal", () => {
    const setup: Found = { status: "found", path: "/home/o'neil/$HOME/bw-access", windows: false };

    expect(build("codex", setup)).toBe(
      `codex mcp add bitwarden -- '/home/o'\\''neil/$HOME/bw-access' mcp`,
    );
  });

  it("offers PowerShell and Command Prompt on Windows, and one shell elsewhere", () => {
    expect(agentShells({ windows: true })).toEqual(["powershell", "cmd"]);
    expect(agentShells({ windows: false })).toEqual(["posix"]);
  });

  describe("on Windows", () => {
    const path = "C:\\Users\\O'Neil\\AppData\\Local\\Programs\\Bitwarden\\bw-access.exe";
    const setup: Found = { status: "found", path, windows: true };

    it("single-quotes the PowerShell command and doubles a quote in the path", () => {
      expect(build("claude-code", setup, "powershell")).toBe(
        "claude mcp add --transport stdio --scope user bitwarden -- " +
          "'C:\\Users\\O''Neil\\AppData\\Local\\Programs\\Bitwarden\\bw-access.exe' mcp",
      );
    });

    it("double-quotes the Command Prompt command, which does not treat single quotes as quotes", () => {
      expect(build("claude-code", setup, "cmd")).toBe(
        "claude mcp add --transport stdio --scope user bitwarden -- " + `"${path}" mcp`,
      );
      expect(build("codex", setup, "cmd")).toBe(`codex mcp add bitwarden -- "${path}" mcp`);
    });

    it.each(["powershell", "cmd"] as const)(
      "keeps a path with spaces in one argument for %s",
      (shell) => {
        const spaced: Found = {
          status: "found",
          path: "C:\\Program Files\\Bitwarden\\bw-access.exe",
          windows: true,
        };
        const quote = shell === "cmd" ? '"' : "'";

        expect(build("codex", spaced, shell)).toBe(
          `codex mcp add bitwarden -- ${quote}C:\\Program Files\\Bitwarden\\bw-access.exe${quote} mcp`,
        );
      },
    );

    it("defaults to PowerShell quoting when no shell is given", () => {
      expect(build("codex", setup)).toContain(`'C:\\Users\\O''Neil`);
    });

    it("escapes backslashes in the JSON config", () => {
      expect(JSON.parse(build("cursor", setup)).mcpServers.bitwarden.command).toBe(path);
    });
  });
});
