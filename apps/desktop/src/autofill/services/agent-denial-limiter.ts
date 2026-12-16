import { Injectable } from "@angular/core";

import { AgentOutcomeStatus, AgentRequester, verifiedSigner } from "../models/agent-request";

const MAX_DENIALS = 3;
const WINDOW_MS = 60_000;
const BLOCK_MS = 5 * 60_000;

/**
 * Stops a requester that keeps being turned down from filling the screen with prompts. Denials
 * and timeouts both count, since a prompt nobody answers is as unwelcome as one that is refused.
 * State is in memory only, so a restart of the app starts clean.
 */
@Injectable({ providedIn: "root" })
export class AgentDenialLimiter {
  private readonly denials = new Map<string, number[]>();
  private readonly blockedUntil = new Map<string, number>();

  /** True while the requester is blocked, so its requests should be refused without a prompt. */
  isBlocked(requester: AgentRequester): boolean {
    const key = requesterKey(requester);
    const until = this.blockedUntil.get(key);
    if (until == null) {
      return false;
    }
    if (Date.now() >= until) {
      this.blockedUntil.delete(key);
      return false;
    }
    return true;
  }

  /** Returns true when this answer is the one that starts a block. */
  record(requester: AgentRequester, status: AgentOutcomeStatus): boolean {
    if (status !== AgentOutcomeStatus.Denied && status !== AgentOutcomeStatus.Timeout) {
      return false;
    }
    const key = requesterKey(requester);
    const now = Date.now();
    const recent = (this.denials.get(key) ?? []).filter((at) => now - at < WINDOW_MS);
    recent.push(now);
    if (recent.length < MAX_DENIALS) {
      this.denials.set(key, recent);
      return false;
    }
    this.denials.delete(key);
    this.blockedUntil.set(key, now + BLOCK_MS);
    return true;
  }

  clear() {
    this.denials.clear();
    this.blockedUntil.clear();
  }
}

/** A verified signer is one requester however it is launched; anything else is told apart by path. */
function requesterKey({ app }: AgentRequester): string {
  const signer = verifiedSigner(app.signer);
  return signer?.id != null ? `signer:${signer.kind}:${signer.id}` : `app:${app.exe ?? app.name}`;
}
