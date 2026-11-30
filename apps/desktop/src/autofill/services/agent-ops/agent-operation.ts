import { UserId } from "@bitwarden/common/types/guid";

import { AgentRequester } from "../../models/agent-request";

/**
 * What a user can switch on for connected agents. Later tiers (read, write, delete, sends,
 * organization) join the session tier as their settings land.
 */
export type AgentOperationTier = "session";

export type AgentOperationContext = {
  /** The active account. Always set for an operation that requires unlock. */
  userId: UserId | undefined;
  requester: AgentRequester;
  /** Epoch ms. An operation must not start changing anything after it. */
  deadline: number;
  /** Aborted when the gate cancels all requests. */
  signal: AbortSignal;
};

/** Thrown by `validate` with text meant for the log; the agent only gets a fixed error. */
export class AgentOperationArgumentError extends Error {}

/**
 * One operation an agent can ask for. `validate` turns the untrusted arguments into the value
 * that `execute` runs, so nothing but the validated value reaches the vault. A result is data
 * that carries no secret value; operations build it from an explicit allowlist, never by
 * spreading a vault object.
 */
export type AgentOperation<TParsed = unknown> = {
  /** The name on the wire; must be one of the operations the native side accepts. */
  name: string;
  tier: AgentOperationTier;
  /** False answers while the vault is locked and opens no dialog. */
  requiresUnlock: boolean;
  validate: (args: Record<string, unknown>) => TParsed;
  execute: (parsed: TParsed, context: AgentOperationContext) => Promise<unknown>;
};
