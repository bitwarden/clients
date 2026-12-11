export const AgentAccessPromptType = Object.freeze({
  Always: "always",
  RememberUntilLock: "rememberUntilLock",
} as const);
export type AgentAccessPromptType =
  (typeof AgentAccessPromptType)[keyof typeof AgentAccessPromptType];

/** What a user can switch on for connected agents. Session tools are always available. */
export const AgentCapabilityTier = Object.freeze({
  Read: "read",
  Write: "write",
  Delete: "delete",
  Sends: "sends",
} as const);
export type AgentCapabilityTier = (typeof AgentCapabilityTier)[keyof typeof AgentCapabilityTier];

export type AgentCapabilities = Record<AgentCapabilityTier, boolean>;

export const DEFAULT_AGENT_CAPABILITIES: AgentCapabilities = Object.freeze({
  read: true,
  write: false,
  delete: false,
  sends: false,
});
