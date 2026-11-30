import {
  SshAgentSetupApplyResult,
  SshAgentSetupEnvironment,
  SshAgentSetupPackaging,
  SshAgentSetupStep,
  SshAgentSetupStepStatus,
  SshAgentVerifyOutcome,
  SshAgentVerifyResult,
} from "../../../autofill/models/ssh-agent-setup";

/**
 * Maps the error classes, reason identifiers and check outcomes sent by the main process to the
 * renderer's own i18n keys. Functions here return keys and positional placeholder values only,
 * never English, so the view translates them. Only identifiers in the maps are translated, so an
 * unknown identifier falls back to generic copy instead of showing a raw key to the user.
 *
 * Every problem ends up in one "needs attention" result with a title and sentences that name the
 * actual cause, and paths, addresses and error classes as facts behind "Technical details".
 */

export const SSH_AGENT_HELP_URL = "https://bitwarden.com/help/ssh-agent/";

/** Where "Try again" goes: the intro, the review of the changes, or the connection check. */
export type SshAgentRetryTarget = "intro" | "choose" | "verify";

/** A line of plain text: an i18n key and its positional values ($1, $2, ...). */
export interface SshAgentDetailLine {
  key: string;
  placeholders: string[];
  /** Continues the line before it, such as the reason after "Bitwarden won't change <file>". */
  tight?: boolean;
}

/**
 * A "Technical details" fact: a translated label and a value that is shown as is, in monospace.
 * Only paths, addresses, commands and error classes are facts. Sentences are never facts.
 */
export interface SshAgentFact {
  labelKey: string;
  value: string;
}

/** What the "needs attention" result shows. */
export interface SshAgentAttention {
  /** What is wrong, in a few words. */
  titleKey: string;
  /** Plain sentences that say what is wrong and what to do next. */
  body: SshAgentDetailLine[];
  /** Paths, addresses and error classes, behind "Technical details". */
  facts: SshAgentFact[];
  retryTarget: SshAgentRetryTarget;
  /** Offers "Restart Bitwarden" because restarting the app is what fixes this problem. */
  offerRestart?: boolean;
  /**
   * Which button is the one primary action when a restart is offered. "restart" when the body tells
   * the user to restart, "retry" when the body tells the user to do something else first and then
   * select Try again. Without a restart offer, Try again is always the primary.
   */
  primaryAction?: "restart" | "retry";
  /**
   * Try again starts the SSH agent first, when the Enable switch is on, and then reads the setup
   * again. Without it Try again would only re-read an agent that nothing has tried to start.
   */
  startAgentOnRetry?: boolean;
}

const GUIDED_COMMAND_KEYS: Readonly<Record<string, string>> = Object.freeze({
  sshAgentSetupGuidedCommandPosixExport: "sshAgentSetupGuidedCmdShellProfile",
  sshAgentSetupGuidedCommandFishExport: "sshAgentSetupGuidedCmdFish",
});

const BLOCKED_REASON_KEYS: Readonly<Record<string, string>> = Object.freeze({
  sshAgentSetupBlockedSymlink: "sshAgentSetupBlockedSymlink",
  sshAgentSetupBlockedOwner: "sshAgentSetupBlockedOwner",
  sshAgentSetupBlockedPermissions: "sshAgentSetupBlockedPermissions",
  sshAgentSetupBlockedNotRegularFile: "sshAgentSetupBlockedNotRegularFile",
  sshAgentSetupBlockedOutsideHome: "sshAgentSetupBlockedOutsideHome",
  sshAgentSetupBlockedFileTooLarge: "sshAgentSetupBlockedTooLarge",
  sshAgentSetupBlockedUnreadable: "sshAgentSetupBlockedUnreadable",
  sshAgentSetupBlockedUnsafeSocketPath: "sshAgentSetupBlockedUnsafeAgentAddress",
  sshAgentSetupBlockedNoSocketAddress: "sshAgentSetupBlockedNoAgentAddress",
  sshAgentSetupBlockedManagedBlockModified: "sshAgentSetupBlockedEdited",
});

function lookup(map: Readonly<Record<string, string>>, id: string | undefined): string | null {
  return id != null && Object.prototype.hasOwnProperty.call(map, id) ? map[id] : null;
}

export function guidedCommandKey(id: string): string {
  return lookup(GUIDED_COMMAND_KEYS, id) ?? "sshAgentSetupGuidedCmdGeneric";
}

/** The reason a file is left alone, or a generic one for an identifier that is not in the map. */
export function blockedReasonKey(id: string | undefined): string {
  return lookup(BLOCKED_REASON_KEYS, id) ?? "sshAgentSetupBlockedGeneric";
}

function line(key: string, ...placeholders: string[]): SshAgentDetailLine {
  return { key, placeholders };
}

/** The reason for a file Bitwarden won't change, which sits close under its file line. */
function reasonLine(id: string | undefined): SshAgentDetailLine {
  return { ...line(blockedReasonKey(id)), tight: true };
}

function fact(labelKey: string, value: string): SshAgentFact {
  return { labelKey, value };
}

function addressFacts(address: string | null | undefined): SshAgentFact[] {
  return address != null ? [fact("sshAgentSetupFactAddress", address)] : [];
}

/** The setup could not be read. The user's files were not touched. */
export function toLoadFailedAttention(retryTarget: SshAgentRetryTarget): SshAgentAttention {
  return {
    titleKey: "sshAgentSetupAttentionLoadFailedTitle",
    body: [line("sshAgentSetupDetailLoadFailed")],
    facts: [],
    retryTarget,
  };
}

interface StartError {
  titleKey: string;
  bodyKey: string;
  /** The body for the Mac App Store, which has no restart button. Defaults to bodyKey. */
  macAppStoreBodyKey?: string;
  restartFixes: boolean;
  /** What the body tells the user to do first. Restart only when the body says to restart. */
  primaryAction: "restart" | "retry";
}

/**
 * What each start error says. Only the errors a restart of the app can fix offer a restart. The
 * primary button is the action the body names first: for an address in use that is Try again after
 * quitting the other program, and a restart is the fallback. For a failed bridge it is the restart.
 */
const START_ERRORS: Readonly<Record<string, StartError>> = Object.freeze({
  "address-in-use": {
    titleKey: "sshAgentSetupAttentionStartAddressInUseTitle",
    bodyKey: "sshAgentSetupDetailStartAddressInUse",
    macAppStoreBodyKey: "sshAgentSetupDetailStartAddressInUseMas",
    restartFixes: true,
    primaryAction: "retry",
  },
  "permission-denied": {
    titleKey: "sshAgentSetupAttentionStartPermissionTitle",
    bodyKey: "sshAgentSetupDetailStartPermission",
    restartFixes: false,
    primaryAction: "retry",
  },
  "bridge-failed": {
    titleKey: "sshAgentSetupAttentionStartBridgeTitle",
    bodyKey: "sshAgentSetupDetailStartBridge",
    macAppStoreBodyKey: "sshAgentSetupDetailStartBridgeMas",
    restartFixes: true,
    primaryAction: "restart",
  },
});

const UNKNOWN_START_ERROR: StartError = {
  titleKey: "sshAgentSetupAttentionStartUnknownTitle",
  bodyKey: "sshAgentSetupDetailStartUnknown",
  restartFixes: false,
  primaryAction: "retry",
};

/** Why the agent is not available, or null when it is running. */
export function toAgentAttention(env: SshAgentSetupEnvironment): SshAgentAttention | null {
  if (env.agentRunning) {
    return null;
  }
  if (!env.agentEnabled) {
    return {
      titleKey: "sshAgentSetupAgentOffTitle",
      body: [line("sshAgentSetupDetailAgentOff")],
      facts: [],
      retryTarget: "choose",
      startAgentOnRetry: true,
    };
  }
  const error = lookupError(env.startErrorCode);
  const macAppStore = env.packaging === SshAgentSetupPackaging.MacAppStore;
  return {
    titleKey: error.titleKey,
    body: [line((macAppStore ? error.macAppStoreBodyKey : undefined) ?? error.bodyKey)],
    facts: [
      fact("sshAgentSetupFactError", env.startErrorCode ?? "unknown"),
      ...addressFacts(env.intendedSocketAddress ?? env.socketAddress),
    ],
    retryTarget: "choose",
    startAgentOnRetry: true,
    // The Mac App Store build can't relaunch itself, so it gets no button it can't honour.
    ...(error.restartFixes && !macAppStore
      ? { offerRestart: true, primaryAction: error.primaryAction }
      : {}),
  };
}

function lookupError(code: string | undefined): StartError {
  return code != null && Object.prototype.hasOwnProperty.call(START_ERRORS, code)
    ? START_ERRORS[code]
    : UNKNOWN_START_ERROR;
}

/** Files Bitwarden refuses to change, and why. Null when no step is blocked. */
export function toBlockedAttention(steps: SshAgentSetupStep[]): SshAgentAttention | null {
  const blocked = steps.filter((step) => step.status === SshAgentSetupStepStatus.Blocked);
  if (blocked.length === 0) {
    return null;
  }
  return {
    titleKey: "sshAgentSetupAttentionBlockedTitle",
    body: blocked.flatMap((step) => [
      line("sshAgentSetupBlockedTitle", step.displayPath),
      reasonLine(step.blockedReasonKey),
    ]),
    facts: blocked.map((step) => fact("sshAgentSetupFactFile", step.displayPath)),
    retryTarget: "choose",
  };
}

const WRITE_FAILED_KEYS: Readonly<Record<string, string>> = Object.freeze({
  "read-only": "sshAgentSetupDetailWriteReadOnly",
  "no-space": "sshAgentSetupDetailWriteNoSpace",
  permission: "sshAgentSetupDetailWritePermission",
});

/**
 * The apply results that failed, or null when every step was saved. One failed kind is named in
 * the title. Different kinds share the generic title and keep their own sentences.
 */
export function toApplyAttention(
  results: SshAgentSetupApplyResult[],
  displayPaths: ReadonlyMap<string, string>,
): SshAgentAttention | null {
  const failures = results.filter(
    (result) => result.errorCode != null || result.status === SshAgentSetupStepStatus.Failed,
  );
  if (failures.length === 0) {
    return null;
  }
  const parts = failures.flatMap((result): SshAgentAttention[] => {
    const path = result.displayPath ?? displayPaths.get(result.stepId);
    const retryTarget = "choose";
    switch (result.errorCode) {
      case "changed-since-preview":
      case "plan-expired":
        return path != null
          ? [
              {
                titleKey: "sshAgentSetupFileChangedTitle",
                body: [line("sshAgentSetupDetailFileChanged", path)],
                facts: [fact("sshAgentSetupFactFile", path)],
                retryTarget,
              },
            ]
          : [];
      case "write-failed": {
        const errorClass = result.writeErrorClass ?? "other";
        return path != null
          ? [
              {
                titleKey: "sshAgentSetupAttentionWriteFailedTitle",
                body: [
                  line(
                    lookup(WRITE_FAILED_KEYS, errorClass) ?? "sshAgentSetupDetailWriteFailed",
                    path,
                  ),
                ],
                facts: [
                  fact("sshAgentSetupFactFile", path),
                  fact("sshAgentSetupFactError", errorClass),
                ],
                retryTarget,
              },
            ]
          : [];
      }
      case "blocked":
        return [
          {
            titleKey: "sshAgentSetupAttentionBlockedTitle",
            body: [
              ...(path != null ? [line("sshAgentSetupBlockedTitle", path)] : []),
              reasonLine(result.blockedReasonKey),
            ],
            facts: path != null ? [fact("sshAgentSetupFactFile", path)] : [],
            retryTarget,
          },
        ];
      default:
        return [];
    }
  });
  if (parts.length === 0) {
    return toApplyFailedAttention();
  }
  const titleKeys = new Set(parts.map((part) => part.titleKey));
  return {
    titleKey: titleKeys.size === 1 ? parts[0].titleKey : "sshAgentSetupAttentionTitle",
    body: parts.flatMap((part) => part.body),
    facts: parts.flatMap((part) => part.facts),
    retryTarget: "choose",
  };
}

/** Applying threw, so it is unknown which files changed. */
export function toApplyFailedAttention(): SshAgentAttention {
  return {
    titleKey: "sshAgentSetupAttentionApplyFailedTitle",
    body: [line("sshAgentSetupDetailApplyFailed")],
    facts: [],
    retryTarget: "choose",
  };
}

/**
 * Reduces the three independent checks to one result, or null when nothing needs attention. Only
 * the first problem is reported, in the order: agent, ssh, new terminals. A check that did not run
 * counts as fine, except that a switched-off agent is reported as such.
 */
export function toVerifyAttention(
  result: SshAgentVerifyResult,
  env: SshAgentSetupEnvironment,
): SshAgentAttention | null {
  const { Unreachable, OtherAgent, NotConfigured, NotChecked } = SshAgentVerifyOutcome;
  const details = result.details;

  // The agent check only skips itself when the agent is switched off, so this holds even when the
  // environment loaded earlier still says it was on.
  if (result.agent === NotChecked) {
    return {
      titleKey: "sshAgentSetupAgentOffTitle",
      body: [line("sshAgentSetupDetailAgentOff")],
      facts: [],
      retryTarget: "verify",
    };
  }
  if (result.agent === Unreachable) {
    return {
      titleKey: "sshAgentSetupVerifyNoResponseTitle",
      body: [line("sshAgentSetupDetailNotResponding")],
      facts: addressFacts(details?.socketAddress ?? env.socketAddress ?? env.intendedSocketAddress),
      retryTarget: "verify",
    };
  }

  if (result.sshClient === OtherAgent) {
    return {
      titleKey: "sshAgentSetupVerifySshOtherAgentTitle",
      body: [line("sshAgentSetupDetailSshOtherAgent")],
      facts:
        details?.identityAgent != null
          ? [fact("sshAgentSetupFactIdentityAgent", details.identityAgent)]
          : [],
      retryTarget: "choose",
    };
  }
  if (result.shell === OtherAgent) {
    return {
      titleKey: "sshAgentSetupAttentionShellOtherAgentTitle",
      body: [line("sshAgentSetupDetailShellOtherAgent")],
      facts:
        details?.overrideFile != null && details.overrideLine != null
          ? [
              fact("sshAgentSetupFactFile", details.overrideFile),
              fact("sshAgentSetupFactLine", String(details.overrideLine)),
            ]
          : [],
      retryTarget: "verify",
    };
  }

  if (result.sshClient === NotConfigured) {
    return {
      titleKey: "sshAgentSetupVerifySshNotConnectedTitle",
      body: [line("sshAgentSetupDetailNotConnected")],
      facts: [],
      retryTarget: "choose",
    };
  }
  if (result.shell === NotConfigured) {
    return {
      titleKey: "sshAgentSetupVerifyShellNotConnectedTitle",
      body: [line("sshAgentSetupDetailShellNotConnected")],
      facts: [],
      retryTarget: "choose",
    };
  }
  if (result.sshClient === Unreachable || result.shell === Unreachable) {
    return toCheckFailedAttention();
  }
  return null;
}

/** The check itself could not run, for example because the verify call threw. */
export function toCheckFailedAttention(): SshAgentAttention {
  return {
    titleKey: "sshAgentSetupAttentionCheckFailedTitle",
    body: [line("sshAgentSetupDetailCheckFailed")],
    facts: [],
    retryTarget: "verify",
  };
}
