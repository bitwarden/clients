import { ClaudeIcon, OpenAIIcon } from "@bitwarden/assets/svg";

import { AGENT_CLIENTS } from "./agent-client-setup";
import { agentLogoFor } from "./agent-logo";

describe("agentLogoFor", () => {
  it.each([
    ["claude-code", ClaudeIcon],
    ["codex", OpenAIIcon],
  ])("returns the logo for the %s agent", (id, logo) => {
    expect(agentLogoFor({ agent: { id, name: "Agent" } })).toBe(logo);
  });

  it("only has logos for ids in the client setup table", () => {
    const withLogo = AGENT_CLIENTS.filter(
      (c) => agentLogoFor({ agent: { id: c.id, name: "x" } }) !== undefined,
    ).map((c) => c.id);
    expect(withLogo).toEqual(["claude-code", "codex"]);
  });

  it("returns nothing for an unknown agent id", () => {
    expect(agentLogoFor({ agent: { id: "somethingElse", name: "Claude Code" } })).toBeUndefined();
  });

  it("returns nothing for ids that only exist on Object.prototype", () => {
    expect(agentLogoFor({ agent: { id: "toString", name: "x" } })).toBeUndefined();
  });

  it("returns nothing when the requester has no agent", () => {
    expect(agentLogoFor({})).toBeUndefined();
  });
});
