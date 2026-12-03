import { browser, expect } from "@wdio/globals";

import { byTestId } from "../selectors";
import { SshKey } from "../ssh/keys";

// The approval dialog (apps/desktop/src/autofill/components/approve-ssh-request.html).
const APPROVAL_DIALOG = "ssh-approval-dialog";
const FORWARDING_WARNING = "ssh-approval-forwarding-warning";
const AUTHORIZE_BUTTON = "ssh-approval-authorize-button";
const DENY_BUTTON = "ssh-approval-deny-button";

const AGENT_SOCKET_ENV = "BITWARDEN_SSH_AUTH_SOCK";

/** Where the sign request the approval dialog shows comes from. */
export const SshRequestOrigin = Object.freeze({
  /** A client on this machine, talking to the agent's socket. */
  Local: "local",
  /** A client on a server the user logged in to with agent forwarding. */
  Forwarded: "forwarded",
} as const);
export type SshRequestOrigin = (typeof SshRequestOrigin)[keyof typeof SshRequestOrigin];

/**
 * Answers the app's SSH approval dialog, which the agent raises for every sign request while
 * "Ask for authorization" is "Always", the default.
 */
export class SshApproval {
  constructor(private driver: WebdriverIO.Browser) {}

  /** Waits for a request to use `key`, from `origin`, and authorizes it. */
  async authorize(key: SshKey, origin: SshRequestOrigin) {
    await this.answer(key, origin, AUTHORIZE_BUTTON);
  }

  /** Waits for a request to use `key`, from `origin`, and denies it. */
  async deny(key: SshKey, origin: SshRequestOrigin) {
    await this.answer(key, origin, DENY_BUTTON);
  }

  private async answer(key: SshKey, origin: SshRequestOrigin, button: string) {
    const dialog = byTestId(this.driver, APPROVAL_DIALOG);

    // Names the vault item, so a request for another key never passes.
    await expect(dialog).toBeDisplayed();
    await expect(dialog).toHaveText(expect.stringContaining(key.name));

    const warning = byTestId(dialog, FORWARDING_WARNING);
    if (origin === SshRequestOrigin.Forwarded) {
      await expect(warning).toBeDisplayed();
    } else {
      await expect(warning).not.toBeDisplayed();
    }

    await byTestId(dialog, button).click();
    await expect(dialog).not.toBeDisplayed();
  }
}

export type SshAgentHandle = {
  /** The agent's socket instead of the user's `~/.bitwarden-ssh-agent.sock`. */
  readonly agentSocket: string;
  readonly approval: SshApproval;
};

/**
 * The SSH agent's socket and its approval dialog. The app takes its socket from the environment it
 * starts with, which wdio.desktop.conf.ts sets for this spec in a temporary directory.
 */
export function useSshAgent(): SshAgentHandle {
  before(() => {
    if (!process.env[AGENT_SOCKET_ENV]) {
      throw new Error(`Add this spec to DESKTOP_SPEC_ENV to set ${AGENT_SOCKET_ENV}.`);
    }
  });

  return {
    get agentSocket() {
      return process.env[AGENT_SOCKET_ENV]!;
    },
    approval: new SshApproval(browser),
  };
}
