import { UserId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { AgentCapabilityTier } from "../../models/agent-access-setting";
import { AgentOperationSummary } from "../../models/agent-operation-summary";
import { AgentRequester } from "../../models/agent-request";

/**
 * Which setting an operation needs. Session operations are always available.
 */
export type AgentOperationTier = "session" | AgentCapabilityTier;

export type AgentOperationApproval = {
  summary: AgentOperationSummary;
  /**
   * Makes the approval one the user can ask to remember until the vault locks. It names exactly
   * what was approved, so a later request is remembered only when it asks for the same thing.
   * Only a read can be remembered, whatever is passed here.
   */
  rememberScope?: string;
  /** Asks for the master password after the dialog when the item requires it. */
  reprompt?: CipherView;
};

export type AgentOperationContext = {
  /** The active account. Set for an operation that requires unlock and is not answered early. */
  userId: UserId | undefined;
  requester: AgentRequester;
  /** Epoch ms. An operation must not start changing anything after it. */
  deadline: number;
  /** Aborted when the gate cancels all requests. */
  signal: AbortSignal;
  /**
   * Throws if the operation's tier has been switched off since the request was accepted. Call it
   * after the approval dialog closes and before changing anything: a dialog can stay open while
   * the user turns the tier off.
   */
  assertTierOn: () => Promise<void>;
  /**
   * Throws, so the request is answered as a timeout, unless at least {@link MIN_TIME_TO_WRITE_MS}
   * remain before the deadline. Call it right after `assertTierOn`, before the first write: the
   * router has stopped listening by the deadline, so a write finishing later would be dropped
   * and the agent would retry it.
   */
  assertTimeToWrite: () => void;
  /**
   * Queues work to run once the answer has reached the main process. Use it for anything that
   * can reload the renderer, which would drop an answer still in flight. It runs only for an
   * approved answer, and a failure is logged, not reported to the agent.
   */
  afterReply: (action: () => Promise<void>) => void;
  /**
   * Asks the user, in the operation dialog, to approve what the summary describes. Resolves once
   * the user has approved, or the approval was remembered. Throws when the user denied it or it
   * ran out of time, so the code after it runs only with an approval.
   */
  approve: (approval: AgentOperationApproval) => Promise<void>;
};

/** The time a write needs for its server call, kept back from the deadline before it starts. */
export const MIN_TIME_TO_WRITE_MS = 15_000;

/** Thrown by `assertTierOn`; the request is answered as disabled. */
export class AgentOperationTierOffError extends Error {}

/** Thrown by `validate` with text meant for the log; the agent only gets a fixed error. */
export class AgentOperationArgumentError extends Error {}

/** Thrown when a well-formed request is refused for a reason that is not its arguments. */
export class AgentOperationRefusedError extends Error {}

export const READ_UNLOCK_MESSAGES = {
  required: "agentAccessReadUnlockRequired",
  timeout: "agentAccessReadUnlockTimeout",
};

export const WRITE_UNLOCK_MESSAGES = {
  required: "agentAccessWriteUnlockRequired",
  timeout: "agentAccessWriteUnlockTimeout",
};

export function requireUser(userId: UserId | undefined): UserId {
  if (userId == null) {
    throw new AgentOperationRefusedError("no active account");
  }
  return userId;
}

/** Approves a write, then re-checks that the tier is still on and that there is time to write. */
export async function approveOnce(
  context: AgentOperationContext,
  approval: AgentOperationApproval,
): Promise<void> {
  await context.approve(approval);
  await context.assertTierOn();
  context.assertTimeToWrite();
}

/** Thrown by `approve` when the user denied the request or the dialog was closed under them. */
export class AgentOperationDeniedError extends Error {}

/** Thrown by `approve` when the request's deadline passed before the user answered. */
export class AgentOperationExpiredError extends Error {}

/** Thrown when nothing in the vault matches what the agent asked for. */
export class AgentOperationNotFoundError extends Error {}

/** Thrown when the gate cancelled the request or its deadline passed before the work finished. */
export class AgentOperationCancelledError extends Error {}

/**
 * Waits for `work`, but stops at the deadline or when the gate cancels. The work itself keeps
 * running, so this only frees the gate's queue.
 */
export function untilCancelled<T>(
  work: Promise<T>,
  { signal, deadline }: Pick<AgentOperationContext, "signal" | "deadline">,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(new AgentOperationCancelledError("cancelled or past its deadline"));
    if (signal.aborted) {
      cancel();
      return;
    }
    const timer = setTimeout(cancel, Math.max(0, deadline - Date.now()));
    signal.addEventListener("abort", cancel, { once: true });
    const settle = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    };
    work.then(
      (value) => {
        settle();
        resolve(value);
      },
      (error: unknown) => {
        settle();
        reject(error);
      },
    );
  });
}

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
  validate: (args: Record<string, unknown>) => TParsed;
  execute: (parsed: TParsed, context: AgentOperationContext) => Promise<unknown>;
} & (
  | {
      /** False answers while the vault is locked and opens no dialog. */
      requiresUnlock: false;
    }
  | {
      requiresUnlock: true;
      /** i18n keys for the toasts shown while waiting for an unlock. */
      unlockMessages: { required: string; timeout: string };
      /**
       * True when the request can be answered right now without the vault, so it neither focuses
       * the window nor waits for an unlock. Checked when the request arrives; `execute` must
       * still cope with the answer having changed by then.
       */
      answersWithoutUnlock?: () => boolean;
    }
);
