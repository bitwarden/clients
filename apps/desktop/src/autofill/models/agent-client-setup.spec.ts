import { AGENT_CLIENTS, AgentClientSetup } from "./agent-client-setup";

describe("AGENT_CLIENTS", () => {
  const macPath = "/Applications/Bitwarden.app/Contents/MacOS/bw-access";
  type Found = Extract<AgentClientSetup, { path: string }>;
  const build = (id: string, setup: Found) => AGENT_CLIENTS.find((c) => c.id === id)!.build(setup);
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
    expect(build("gemini-cli", mac)).toBe(`gemini mcp add -s user bitwarden '${macPath}' mcp`);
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
    expect(build("gemini-cli", setup)).toContain(
      "-e 'BITWARDEN_ACCESS_SOCK=/home/me/.debug/.bitwarden-access.sock'",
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

  it("quotes for PowerShell and escapes backslashes in JSON on Windows", () => {
    const path = "C:\\Users\\O'Neil\\AppData\\Local\\Programs\\Bitwarden\\bw-access.exe";
    const setup: Found = { status: "found", path, windows: true };

    expect(build("claude-code", setup)).toBe(
      "claude mcp add --transport stdio --scope user bitwarden -- " +
        "'C:\\Users\\O''Neil\\AppData\\Local\\Programs\\Bitwarden\\bw-access.exe' mcp",
    );
    expect(JSON.parse(build("cursor", setup)).mcpServers.bitwarden.command).toBe(path);
  });
});
