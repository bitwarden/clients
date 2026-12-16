/** Mirrors napi `agent_access`; the renderer can't import napi. */

export const AgentOutcomeStatus = Object.freeze({
  Approved: "approved",
  Denied: "denied",
  NotFound: "notFound",
  Locked: "locked",
  Timeout: "timeout",
  Error: "error",
  /** What the operation needs is turned off in the desktop app's settings. */
  Disabled: "disabled",
  /** The requester may not receive what it asked for, whatever the user would say. */
  Refused: "refused",
} as const);
export type AgentOutcomeStatus = (typeof AgentOutcomeStatus)[keyof typeof AgentOutcomeStatus];

export type AgentSigner = {
  kind: "developerId" | "platform" | "adHoc" | "other";
  id?: string;
  organization?: string;
  valid: boolean;
};

export type AgentProcess = { pid: number; name: string; exe?: string; signer?: AgentSigner };

/** Set by the OS-facing listener, never by the client. `chain` runs from the socket peer up. */
export type AgentRequester = {
  app: AgentProcess;
  chain: AgentProcess[];
  /** The peer is the `bw-access` shipped with this app, so its `purpose` holds. */
  bundledCli: boolean;
  /**
   * Set by the native side only when the app's verified signature matches a known agent. The id
   * matches an id in `agent-client-setup.ts`.
   */
  agent?: { id: string; name: string };
};

/** Only an Apple-anchored signature names who signed; ad hoc and self-signed ones prove nothing. */
export function verifiedSigner(signer?: AgentSigner): AgentSigner | undefined {
  return signer?.valid && (signer.kind === "developerId" || signer.kind === "platform")
    ? signer
    : undefined;
}

export type AgentCredentialQuery = { domain?: string; id?: string; search?: string };

/**
 * Client-reported. `command` and `env` (variable name to credential field) are shown to the user;
 * only the bundled CLI sets the variables, and only for the command it runs. `fields` narrows what
 * is released and shown, and never widens it; empty or missing means all.
 */
export type AgentPurpose = { command?: string; env: Record<string, string>; fields?: string[] };

export type AgentCredentialRequestKind = {
  type: "credential";
  query: AgentCredentialQuery;
  purpose?: AgentPurpose;
};

/** A vault operation by name; `argsJson` is the JSON text of its arguments object. */
export type AgentOperationRequestKind = {
  type: "operation";
  op: string;
  argsJson: string;
};

export type AgentRequestKind = AgentCredentialRequestKind | AgentOperationRequestKind;

export type AgentRequest<K extends AgentRequestKind = AgentRequestKind> = {
  /** Main's broker id. */
  requestId: number;
  kind: K;
  requester: AgentRequester;
  /** Epoch ms after which nobody waits for the answer. */
  deadline: number;
};

export type AgentCredentialField = "username" | "password" | "totp";

export type AgentCredential = {
  username?: string;
  password?: string;
  totp?: string;
  credentialId?: string;
};

export type AgentOutcome = {
  status: AgentOutcomeStatus;
  credential?: AgentCredential;
  /** JSON text of an approved operation's result. It never holds a secret value. */
  resultJson?: string;
};
