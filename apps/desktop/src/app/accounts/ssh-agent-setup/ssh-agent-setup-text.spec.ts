import {
  SshAgentSetupApplyResult,
  SshAgentSetupEnvironment,
  SshAgentSetupMode,
  SshAgentSetupPackaging,
  SshAgentSetupStep,
  SshAgentSetupStepKind,
  SshAgentSetupStepStatus,
  SshAgentVerifyOutcome,
  SshAgentVerifyResult,
} from "../../../autofill/models/ssh-agent-setup";

import {
  blockedReasonKey,
  guidedCommandKey,
  toAgentAttention,
  toApplyAttention,
  toApplyFailedAttention,
  toBlockedAttention,
  toCheckFailedAttention,
  toLoadFailedAttention,
  toVerifyAttention,
} from "./ssh-agent-setup-text";

const env = (overrides: Partial<SshAgentSetupEnvironment> = {}): SshAgentSetupEnvironment => ({
  platform: "mac",
  packaging: "standard",
  mode: SshAgentSetupMode.Automatic,
  socketAddress: "/home/u/.bitwarden-ssh-agent.sock",
  intendedSocketAddress: "/home/u/.bitwarden-ssh-agent.sock",
  agentEnabled: true,
  agentRunning: true,
  otherAgents: [],
  ...overrides,
});

const ok = SshAgentVerifyOutcome.Ok;
const verifyResult = (overrides: Partial<SshAgentVerifyResult> = {}): SshAgentVerifyResult => ({
  agent: ok,
  sshClient: ok,
  shell: ok,
  ...overrides,
});

const bodyKeys = (attention: { body: { key: string }[] } | null) =>
  attention?.body.map((l) => l.key);
const facts = (attention: { facts: { labelKey: string; value: string }[] } | null) =>
  attention?.facts.map((f) => [f.labelKey, f.value]);
const line = (key: string, ...placeholders: string[]) => ({ key, placeholders });

describe("ssh agent setup text", () => {
  describe("key lookups", () => {
    it("maps known command ids and falls back for unknown ones", () => {
      expect(guidedCommandKey("sshAgentSetupGuidedCommandPosixExport")).toBe(
        "sshAgentSetupGuidedCmdShellProfile",
      );
      expect(guidedCommandKey("nope")).toBe("sshAgentSetupGuidedCmdGeneric");
    });

    it("maps known blocked reasons and falls back for unknown ones, never a raw key", () => {
      expect(blockedReasonKey("sshAgentSetupBlockedSymlink")).toBe("sshAgentSetupBlockedSymlink");
      expect(blockedReasonKey("toString")).toBe("sshAgentSetupBlockedGeneric");
      expect(blockedReasonKey(undefined)).toBe("sshAgentSetupBlockedGeneric");
    });
  });

  describe("toLoadFailedAttention", () => {
    it("says the setup could not be read and keeps where the flow was headed", () => {
      expect(toLoadFailedAttention("verify")).toEqual({
        titleKey: "sshAgentSetupAttentionLoadFailedTitle",
        body: [line("sshAgentSetupDetailLoadFailed")],
        facts: [],
        retryTarget: "verify",
      });
    });
  });

  describe("toAgentAttention", () => {
    it("is null while the agent is running", () => {
      expect(toAgentAttention(env())).toBeNull();
    });

    it("starts the agent on Try again when it is off or failed to start", () => {
      expect(
        toAgentAttention(env({ agentEnabled: false, agentRunning: false }))?.startAgentOnRetry,
      ).toBe(true);
      expect(
        toAgentAttention(
          env({ agentRunning: false, socketAddress: null, startErrorCode: "address-in-use" }),
        )?.startAgentOnRetry,
      ).toBe(true);
    });

    it("names a switched-off agent in the title", () => {
      const attention = toAgentAttention(env({ agentEnabled: false, agentRunning: false }));

      expect(attention?.titleKey).toBe("sshAgentSetupAgentOffTitle");
      expect(bodyKeys(attention)).toEqual(["sshAgentSetupDetailAgentOff"]);
      expect(attention?.facts).toEqual([]);
    });

    it.each([
      ["address-in-use", "AddressInUse", true],
      ["permission-denied", "Permission", false],
      ["bridge-failed", "Bridge", true],
      ["unknown", "Unknown", false],
    ] as const)(
      "reports a failed start (%s) with its own title and body, and the error class and address as facts",
      (startErrorCode, name, restartFixes) => {
        const attention = toAgentAttention(
          env({ agentRunning: false, socketAddress: null, startErrorCode }),
        );

        expect(attention?.titleKey).toBe(`sshAgentSetupAttentionStart${name}Title`);
        expect(bodyKeys(attention)).toEqual([`sshAgentSetupDetailStart${name}`]);
        expect(facts(attention)).toEqual([
          ["sshAgentSetupFactError", startErrorCode],
          ["sshAgentSetupFactAddress", "/home/u/.bitwarden-ssh-agent.sock"],
        ]);
        expect(attention?.retryTarget).toBe("choose");
        expect(attention?.offerRestart === true).toBe(restartFixes);
      },
    );

    it.each([
      ["address-in-use", "retry"],
      ["bridge-failed", "restart"],
    ] as const)(
      "makes the action the body names first the primary for %s (%s)",
      (startErrorCode, primaryAction) => {
        const attention = toAgentAttention(
          env({ agentRunning: false, socketAddress: null, startErrorCode }),
        );

        expect(attention?.offerRestart).toBe(true);
        expect(attention?.primaryAction).toBe(primaryAction);
      },
    );

    it.each([
      ["address-in-use", "AddressInUse"],
      ["bridge-failed", "Bridge"],
    ] as const)(
      "does not offer a restart on the Mac App Store for %s, and says to quit and open Bitwarden",
      (startErrorCode, name) => {
        const attention = toAgentAttention(
          env({
            packaging: SshAgentSetupPackaging.MacAppStore,
            agentRunning: false,
            socketAddress: null,
            startErrorCode,
          }),
        );

        expect(attention?.titleKey).toBe(`sshAgentSetupAttentionStart${name}Title`);
        expect(bodyKeys(attention)).toEqual([`sshAgentSetupDetailStart${name}Mas`]);
        expect(attention?.offerRestart).toBeUndefined();
        expect(attention?.primaryAction).toBeUndefined();
      },
    );

    it("keeps the standard body for errors that have no Mac App Store wording", () => {
      const attention = toAgentAttention(
        env({
          packaging: SshAgentSetupPackaging.MacAppStore,
          agentRunning: false,
          socketAddress: null,
          startErrorCode: "permission-denied",
        }),
      );

      expect(bodyKeys(attention)).toEqual(["sshAgentSetupDetailStartPermission"]);
    });

    it("reports an unknown error class and no address when neither is known", () => {
      const attention = toAgentAttention(
        env({ agentRunning: false, socketAddress: null, intendedSocketAddress: null }),
      );

      expect(attention?.titleKey).toBe("sshAgentSetupAttentionStartUnknownTitle");
      expect(facts(attention)).toEqual([["sshAgentSetupFactError", "unknown"]]);
    });
  });

  describe("toBlockedAttention", () => {
    const step = (status: SshAgentSetupStepStatus): SshAgentSetupStep => ({
      id: "zshrc",
      kind: SshAgentSetupStepKind.ShellProfile,
      status,
      displayPath: "~/.zshrc",
      addedLines: [],
      blockedReasonKey: "sshAgentSetupBlockedOwner",
    });

    it("is null when nothing is blocked", () => {
      expect(toBlockedAttention([step(SshAgentSetupStepStatus.Pending)])).toBeNull();
    });

    it("names each blocked file and why, with the path as a fact", () => {
      expect(toBlockedAttention([step(SshAgentSetupStepStatus.Blocked)])).toEqual({
        titleKey: "sshAgentSetupAttentionBlockedTitle",
        body: [
          line("sshAgentSetupBlockedTitle", "~/.zshrc"),
          { ...line("sshAgentSetupBlockedOwner"), tight: true },
        ],
        facts: [{ labelKey: "sshAgentSetupFactFile", value: "~/.zshrc" }],
        retryTarget: "choose",
      });
    });
  });

  describe("toApplyAttention", () => {
    const paths = new Map([["zshrc", "~/.zshrc"]]);
    const failed = (overrides: Partial<SshAgentSetupApplyResult>): SshAgentSetupApplyResult => ({
      stepId: "zshrc",
      status: SshAgentSetupStepStatus.Failed,
      ...overrides,
    });

    it("is null when every step was saved", () => {
      expect(
        toApplyAttention([{ stepId: "zshrc", status: SshAgentSetupStepStatus.Applied }], paths),
      ).toBeNull();
    });

    it.each(["changed-since-preview", "plan-expired"] as const)(
      "reports %s as a changed file, using the planned path",
      (errorCode) => {
        expect(toApplyAttention([failed({ errorCode })], paths)).toEqual({
          titleKey: "sshAgentSetupFileChangedTitle",
          body: [line("sshAgentSetupDetailFileChanged", "~/.zshrc")],
          facts: [{ labelKey: "sshAgentSetupFactFile", value: "~/.zshrc" }],
          retryTarget: "choose",
        });
      },
    );

    it.each([
      ["read-only", "sshAgentSetupDetailWriteReadOnly"],
      ["no-space", "sshAgentSetupDetailWriteNoSpace"],
      ["permission", "sshAgentSetupDetailWritePermission"],
      ["other", "sshAgentSetupDetailWriteFailed"],
    ] as const)("explains a %s write failure in its own words", (writeErrorClass, bodyKey) => {
      const attention = toApplyAttention(
        [failed({ errorCode: "write-failed", displayPath: "~/.ssh/config", writeErrorClass })],
        paths,
      );

      expect(attention?.titleKey).toBe("sshAgentSetupAttentionWriteFailedTitle");
      expect(attention?.body).toEqual([line(bodyKey, "~/.ssh/config")]);
      expect(facts(attention)).toEqual([
        ["sshAgentSetupFactFile", "~/.ssh/config"],
        ["sshAgentSetupFactError", writeErrorClass],
      ]);
    });

    it("defaults the write error class to other", () => {
      const attention = toApplyAttention([failed({ errorCode: "write-failed" })], paths);

      expect(bodyKeys(attention)).toEqual(["sshAgentSetupDetailWriteFailed"]);
      expect(facts(attention)?.[1]).toEqual(["sshAgentSetupFactError", "other"]);
    });

    it("reports a blocked file with the reason, or a generic one for an unknown reason", () => {
      const symlink = toApplyAttention(
        [failed({ errorCode: "blocked", blockedReasonKey: "sshAgentSetupBlockedSymlink" })],
        paths,
      );
      expect(symlink?.titleKey).toBe("sshAgentSetupAttentionBlockedTitle");
      expect(symlink?.body).toEqual([
        line("sshAgentSetupBlockedTitle", "~/.zshrc"),
        { ...line("sshAgentSetupBlockedSymlink"), tight: true },
      ]);
      expect(
        bodyKeys(
          toApplyAttention([failed({ errorCode: "blocked", blockedReasonKey: "x" })], paths),
        ),
      ).toEqual(["sshAgentSetupBlockedTitle", "sshAgentSetupBlockedGeneric"]);
    });

    it("falls back to the setup-didn't-finish message for an unknown failure", () => {
      for (const result of [failed({ errorCode: "unknown" }), failed({})]) {
        const attention = toApplyAttention([result], paths);
        expect(attention?.titleKey).toBe("sshAgentSetupAttentionApplyFailedTitle");
        expect(bodyKeys(attention)).toEqual(["sshAgentSetupDetailApplyFailed"]);
      }
    });

    it("keeps one failed kind's title, and uses the generic title for different kinds", () => {
      const sameKind = toApplyAttention(
        [
          failed({ errorCode: "changed-since-preview" }),
          failed({ stepId: "ssh-config", errorCode: "plan-expired", displayPath: "~/.ssh/config" }),
        ],
        paths,
      );
      expect(sameKind?.titleKey).toBe("sshAgentSetupFileChangedTitle");
      expect(sameKind?.body).toHaveLength(2);

      const mixed = toApplyAttention(
        [
          failed({ errorCode: "changed-since-preview" }),
          failed({ stepId: "ssh-config", errorCode: "write-failed", displayPath: "~/.ssh/config" }),
        ],
        paths,
      );
      expect(mixed?.titleKey).toBe("sshAgentSetupAttentionTitle");
      expect(bodyKeys(mixed)).toEqual([
        "sshAgentSetupDetailFileChanged",
        "sshAgentSetupDetailWriteFailed",
      ]);
    });
  });

  describe("toVerifyAttention", () => {
    it("is null when every check passes", () => {
      expect(toVerifyAttention(verifyResult(), env())).toBeNull();
    });

    it("treats checks that did not run as fine", () => {
      const notChecked = SshAgentVerifyOutcome.NotChecked;
      expect(
        toVerifyAttention(verifyResult({ sshClient: notChecked, shell: notChecked }), env()),
      ).toBeNull();
    });

    it("treats a vault with no keys as fine", () => {
      expect(
        toVerifyAttention(verifyResult({ agent: SshAgentVerifyOutcome.NoKeys }), env()),
      ).toBeNull();
    });

    it("reports a switched-off agent when the agent check did not run", () => {
      const attention = toVerifyAttention(
        verifyResult({ agent: SshAgentVerifyOutcome.NotChecked }),
        env({ agentEnabled: false }),
      );

      expect(attention?.titleKey).toBe("sshAgentSetupAgentOffTitle");
      expect(bodyKeys(attention)).toEqual(["sshAgentSetupDetailAgentOff"]);
      expect(attention?.retryTarget).toBe("verify");
    });

    it("reports a switched-off agent even when the environment loaded earlier said it was on", () => {
      const attention = toVerifyAttention(
        verifyResult({
          agent: SshAgentVerifyOutcome.NotChecked,
          sshClient: SshAgentVerifyOutcome.NotConfigured,
          shell: SshAgentVerifyOutcome.NotConfigured,
        }),
        env({ agentEnabled: true }),
      );

      expect(attention?.titleKey).toBe("sshAgentSetupAgentOffTitle");
      expect(bodyKeys(attention)).toEqual(["sshAgentSetupDetailAgentOff"]);
    });

    it("tells an agent that is down apart from a setup that is missing", () => {
      const down = toVerifyAttention(
        verifyResult({
          agent: SshAgentVerifyOutcome.Unreachable,
          sshClient: SshAgentVerifyOutcome.NotConfigured,
          shell: SshAgentVerifyOutcome.NotConfigured,
        }),
        env(),
      );
      const missing = toVerifyAttention(
        verifyResult({ sshClient: SshAgentVerifyOutcome.NotConfigured }),
        env(),
      );

      expect(down?.titleKey).toBe("sshAgentSetupVerifyNoResponseTitle");
      expect(missing?.titleKey).toBe("sshAgentSetupVerifySshNotConnectedTitle");
      expect(bodyKeys(down)).not.toEqual(bodyKeys(missing));
    });

    it("reports an agent that does not answer, with its address as a fact", () => {
      const attention = toVerifyAttention(
        verifyResult({
          agent: SshAgentVerifyOutcome.Unreachable,
          details: { socketAddress: "/tmp/agent.sock" },
        }),
        env(),
      );

      expect(attention).toEqual({
        titleKey: "sshAgentSetupVerifyNoResponseTitle",
        body: [line("sshAgentSetupDetailNotResponding")],
        facts: [{ labelKey: "sshAgentSetupFactAddress", value: "/tmp/agent.sock" }],
        retryTarget: "verify",
      });
    });

    it("reports ssh using another agent and sends Try again back to the review", () => {
      const attention = toVerifyAttention(
        verifyResult({
          sshClient: SshAgentVerifyOutcome.OtherAgent,
          details: { identityAgent: "/tmp/other.sock" },
        }),
        env(),
      );

      expect(attention).toEqual({
        titleKey: "sshAgentSetupVerifySshOtherAgentTitle",
        body: [line("sshAgentSetupDetailSshOtherAgent")],
        facts: [{ labelKey: "sshAgentSetupFactIdentityAgent", value: "/tmp/other.sock" }],
        retryTarget: "choose",
      });
    });

    it("reports new terminals using another agent, with where it is set, and checks again", () => {
      const attention = toVerifyAttention(
        verifyResult({
          shell: SshAgentVerifyOutcome.OtherAgent,
          details: { overrideFile: "~/.zshrc", overrideLine: 5 },
        }),
        env(),
      );

      expect(attention).toEqual({
        titleKey: "sshAgentSetupAttentionShellOtherAgentTitle",
        body: [line("sshAgentSetupDetailShellOtherAgent")],
        facts: [
          { labelKey: "sshAgentSetupFactFile", value: "~/.zshrc" },
          { labelKey: "sshAgentSetupFactLine", value: "5" },
        ],
        retryTarget: "verify",
      });
    });

    it("leaves out the facts when the details are missing", () => {
      const ssh = toVerifyAttention(
        verifyResult({ sshClient: SshAgentVerifyOutcome.OtherAgent }),
        env(),
      );
      const shell = toVerifyAttention(
        verifyResult({ shell: SshAgentVerifyOutcome.OtherAgent }),
        env(),
      );

      expect(bodyKeys(ssh)).toEqual(["sshAgentSetupDetailSshOtherAgent"]);
      expect(ssh?.facts).toEqual([]);
      expect(bodyKeys(shell)).toEqual(["sshAgentSetupDetailShellOtherAgent"]);
      expect(shell?.facts).toEqual([]);
    });

    it.each([
      [
        "ssh",
        { sshClient: SshAgentVerifyOutcome.NotConfigured },
        "sshAgentSetupVerifySshNotConnectedTitle",
        "sshAgentSetupDetailNotConnected",
      ],
      [
        "new terminals",
        { shell: SshAgentVerifyOutcome.NotConfigured },
        "sshAgentSetupVerifyShellNotConnectedTitle",
        "sshAgentSetupDetailShellNotConnected",
      ],
    ] as const)(
      "reports %s not connected with text for that cause and sends Try again back to the review",
      (_n, over, titleKey, bodyKey) => {
        expect(toVerifyAttention(verifyResult(over), env())).toEqual({
          titleKey,
          body: [line(bodyKey)],
          facts: [],
          retryTarget: "choose",
        });
      },
    );

    it.each([
      ["ssh", { sshClient: SshAgentVerifyOutcome.Unreachable }],
      ["new terminals", { shell: SshAgentVerifyOutcome.Unreachable }],
    ] as const)("reports a %s check that could not run and checks again", (_n, over) => {
      const attention = toVerifyAttention(verifyResult(over), env());

      expect(attention).toEqual(toCheckFailedAttention());
      expect(attention?.titleKey).toBe("sshAgentSetupAttentionCheckFailedTitle");
    });

    it("reports only the first problem, in the order agent, ssh, new terminals", () => {
      const agentFirst = toVerifyAttention(
        verifyResult({
          agent: SshAgentVerifyOutcome.Unreachable,
          sshClient: SshAgentVerifyOutcome.OtherAgent,
          shell: SshAgentVerifyOutcome.OtherAgent,
        }),
        env(),
      );
      expect(bodyKeys(agentFirst)).toEqual(["sshAgentSetupDetailNotResponding"]);
      expect(facts(agentFirst)).toEqual([
        ["sshAgentSetupFactAddress", "/home/u/.bitwarden-ssh-agent.sock"],
      ]);
      expect(
        bodyKeys(
          toVerifyAttention(
            verifyResult({
              sshClient: SshAgentVerifyOutcome.OtherAgent,
              shell: SshAgentVerifyOutcome.OtherAgent,
            }),
            env(),
          ),
        ),
      ).toEqual(["sshAgentSetupDetailSshOtherAgent"]);
    });
  });

  describe("every cause", () => {
    it("has its own title, so no two different causes share the same headline", () => {
      const titles = [
        toLoadFailedAttention("intro"),
        toAgentAttention(env({ agentEnabled: false, agentRunning: false })),
        toAgentAttention(env({ agentRunning: false, startErrorCode: "address-in-use" })),
        toAgentAttention(env({ agentRunning: false, startErrorCode: "permission-denied" })),
        toAgentAttention(env({ agentRunning: false, startErrorCode: "bridge-failed" })),
        toAgentAttention(env({ agentRunning: false })),
        toApplyFailedAttention(),
        toCheckFailedAttention(),
        toVerifyAttention(verifyResult({ agent: SshAgentVerifyOutcome.Unreachable }), env()),
        toVerifyAttention(verifyResult({ sshClient: SshAgentVerifyOutcome.OtherAgent }), env()),
        toVerifyAttention(verifyResult({ shell: SshAgentVerifyOutcome.OtherAgent }), env()),
        toVerifyAttention(verifyResult({ sshClient: SshAgentVerifyOutcome.NotConfigured }), env()),
        toVerifyAttention(verifyResult({ shell: SshAgentVerifyOutcome.NotConfigured }), env()),
      ].map((attention) => attention?.titleKey);

      expect(titles.every((title) => title != null)).toBe(true);
      expect(new Set(titles).size).toBe(titles.length);
    });
  });
});
