import { ClaudeIcon, OpenAIIcon } from "@bitwarden/assets/svg";
import type { BitSvg } from "@bitwarden/assets/svg";

import { AgentRequester } from "./agent-request";

/** Logos by agent id, the ids in `agent-client-setup.ts` that the native matcher assigns. */
const AGENT_LOGOS: Readonly<Record<string, BitSvg>> = Object.freeze({
  "claude-code": ClaudeIcon,
  codex: OpenAIIcon,
});

/**
 * The logo for a requester. Only `requester.agent` counts: the native side sets it from the
 * verified signature. The process name, path and signer are chosen by the caller, so they are
 * never consulted here.
 */
export function agentLogoFor(requester: Pick<AgentRequester, "agent">): BitSvg | undefined {
  const id = requester.agent?.id;
  return id !== undefined && Object.prototype.hasOwnProperty.call(AGENT_LOGOS, id)
    ? AGENT_LOGOS[id]
    : undefined;
}
