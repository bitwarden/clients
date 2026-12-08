import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { SYSTEM_THEME_OBSERVABLE } from "@bitwarden/angular/services/injection-tokens";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { BaseButtonDirective, DIALOG_DATA, DialogRef, ToastService } from "@bitwarden/components";

import {
  SshAgentSetupEnvironment,
  SshAgentSetupMode,
  SshAgentSetupPlan,
  SshAgentSetupStepKind,
  SshAgentSetupStepStatus,
  SshAgentVerifyOutcome,
  SshAgentVerifyResult,
} from "../../../autofill/models/ssh-agent-setup";
import { DesktopSettingsService } from "../../../platform/services/desktop-settings.service";

import {
  SshAgentSetupDialogComponent,
  SshAgentSetupDialogData,
  SshAgentSetupStartAt,
} from "./ssh-agent-setup-dialog.component";
import { SSH_AGENT_HELP_URL } from "./ssh-agent-setup-text";
import { SshAgentSetupClient } from "./ssh-agent-setup.client";

// bit-dialog and bit-status-lockup observe layout; JSDOM implements neither observer.
class ObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
global.ResizeObserver = ObserverStub as unknown as typeof ResizeObserver;
global.IntersectionObserver = ObserverStub as unknown as typeof IntersectionObserver;

const automaticEnvironment = (
  overrides: Partial<SshAgentSetupEnvironment> = {},
): SshAgentSetupEnvironment => ({
  platform: "mac",
  packaging: "standard",
  mode: SshAgentSetupMode.Automatic,
  socketAddress: "/Users/test/.bitwarden-ssh-agent.sock",
  intendedSocketAddress: "/Users/test/.bitwarden-ssh-agent.sock",
  agentEnabled: true,
  agentRunning: true,
  otherAgents: [],
  ...overrides,
});

const plan = (overrides: Partial<SshAgentSetupPlan> = {}): SshAgentSetupPlan => ({
  planId: "plan-1",
  steps: [
    {
      id: "ssh-config",
      kind: SshAgentSetupStepKind.SshConfigInclude,
      status: SshAgentSetupStepStatus.Pending,
      displayPath: "~/.ssh/config",
      addedLines: ["Include ~/.ssh/bitwarden_agent.conf # Added by Bitwarden"],
    },
    {
      id: "zshrc",
      kind: SshAgentSetupStepKind.ShellProfile,
      status: SshAgentSetupStepStatus.Conflict,
      displayPath: "~/.zshrc",
      addedLines: ["export SSH_AUTH_SOCK=~/.bitwarden-ssh-agent.sock # Added by Bitwarden"],
      conflict: { existingLine: "export SSH_AUTH_SOCK=~/.other/agent.sock", lineNumber: 12 },
    },
    {
      id: "bashrc",
      kind: SshAgentSetupStepKind.ShellProfile,
      status: SshAgentSetupStepStatus.Blocked,
      displayPath: "~/.bashrc",
      addedLines: ["export SSH_AUTH_SOCK=~/.bitwarden-ssh-agent.sock"],
      blockedReasonKey: "sshAgentSetupBlockedSymlink",
    },
  ],
  guidedCommands: [],
  ...overrides,
});

const allOk: SshAgentVerifyResult = {
  agent: SshAgentVerifyOutcome.Ok,
  sshClient: SshAgentVerifyOutcome.Ok,
  shell: SshAgentVerifyOutcome.Ok,
};

describe("SshAgentSetupDialogComponent", () => {
  let fixture: ComponentFixture<SshAgentSetupDialogComponent>;
  let client: MockProxy<SshAgentSetupClient>;
  let dialogRef: MockProxy<DialogRef<void>>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let sshAgentEnabled$: BehaviorSubject<boolean>;

  const query = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
    fixture.nativeElement.querySelector(selector);
  const queryAll = (selector: string): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll(selector));
  const text = (selector: string) => query(selector)?.textContent?.trim() ?? "";
  const view = () => query("[data-testid='ssh-agent-setup-dialog']")?.dataset.view;

  const radio = (id: "bitwarden" | "current") =>
    query<HTMLInputElement>(`#ssh-agent-setup_radio_${id}`);
  const click = async (selector: string) => {
    query<HTMLButtonElement>(selector)?.click();
    await settle();
  };
  const apply = () => click("#ssh-agent-setup_button_apply");
  const choose = async (id: "bitwarden" | "current") => {
    radio(id)?.click();
    await settle();
  };

  /** Lets pending client promises resolve and the view catch up. */
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };

  const i18nService = mock<I18nService>();

  const create = async (data: SshAgentSetupDialogData = {}, { skipIntro = true } = {}) => {
    await TestBed.configureTestingModule({
      imports: [SshAgentSetupDialogComponent, NoopAnimationsModule],
      providers: [
        { provide: SshAgentSetupClient, useValue: client },
        { provide: DialogRef, useValue: dialogRef },
        { provide: DIALOG_DATA, useValue: data },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: DesktopSettingsService, useValue: { sshAgentEnabled$ } },
        {
          provide: ThemeStateService,
          useValue: { selectedTheme$: new BehaviorSubject(ThemeTypes.Light) },
        },
        { provide: SYSTEM_THEME_OBSERVABLE, useValue: new BehaviorSubject(ThemeTypes.Light) },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SshAgentSetupDialogComponent);
    fixture.detectChanges();
    await settle();
    if (skipIntro && query("#ssh-agent-setup_button_intro-set-up") != null) {
      await click("#ssh-agent-setup_button_intro-set-up");
    }
  };

  beforeEach(() => {
    jest.clearAllMocks();
    i18nService.t.mockImplementation((key: string) => key);
    client = mock<SshAgentSetupClient>();
    dialogRef = mock<DialogRef<void>>();
    platformUtilsService = mock<PlatformUtilsService>();
    sshAgentEnabled$ = new BehaviorSubject(true);
    client.getEnvironment.mockResolvedValue(automaticEnvironment());
    client.getPlan.mockResolvedValue(plan());
    client.verify.mockResolvedValue(allOk);
  });

  /** Ids of the elements that received focus since the spy was last cleared. */
  let focusSpy: jest.SpyInstance;
  const focused = () => focusSpy.mock.contexts.map((el) => (el as HTMLElement).id).filter(Boolean);

  beforeEach(() => {
    focusSpy = jest.spyOn(HTMLElement.prototype, "focus");
  });

  afterEach(() => {
    focusSpy.mockRestore();
  });

  const clean = (el: HTMLElement) => el.textContent?.replace(/\s+/g, " ").trim();
  const attentionBody = () => queryAll("[data-testid='ssh-agent-setup-attention-body']").map(clean);
  /** Label and value of each technical detail. */
  const attentionFacts = () =>
    queryAll("[data-testid='ssh-agent-setup-technical-details'] dl > div").map((row) => [
      clean(row.querySelector("dt") as HTMLElement),
      clean(row.querySelector("dd") as HTMLElement),
    ]);

  describe("intro", () => {
    it("shows first, with nothing applied", async () => {
      await create({}, { skipIntro: false });

      expect(view()).toBe("intro");
      expect(text("[data-testid='ssh-agent-setup-intro-text']")).toBe("sshAgentSetupIntroDesc");
      expect(client.apply).not.toHaveBeenCalled();
      expect(query("#ssh-agent-setup_button_skip")).toBeNull();
    });

    it("moves to the review on Set up without applying anything", async () => {
      await create({}, { skipIntro: false });
      await click("#ssh-agent-setup_button_intro-set-up");

      expect(view()).toBe("choose");
      expect(client.apply).not.toHaveBeenCalled();
    });

    it("reads the environment again on Set up, so an agent switched off and on is seen as on", async () => {
      client.getEnvironment.mockResolvedValueOnce(
        automaticEnvironment({ agentEnabled: false, agentRunning: false, socketAddress: null }),
      );
      await create({}, { skipIntro: false });
      expect(view()).toBe("intro");

      await click("#ssh-agent-setup_button_intro-set-up");

      expect(view()).toBe("choose");
      expect(query("[data-testid='ssh-agent-setup-attention']")).toBeNull();
    });

    it("starts an agent that is still starting when Set up is selected, then reads the environment", async () => {
      client.getEnvironment
        .mockResolvedValueOnce(automaticEnvironment({ agentRunning: false, socketAddress: null }))
        .mockResolvedValueOnce(automaticEnvironment({ agentRunning: false, socketAddress: null }))
        .mockResolvedValue(automaticEnvironment());
      client.restartAgent.mockResolvedValue(automaticEnvironment());
      await create({}, { skipIntro: false });

      await click("#ssh-agent-setup_button_intro-set-up");

      expect(client.restartAgent).toHaveBeenCalledTimes(1);
      expect(view()).toBe("choose");
    });

    it("does not start the agent on Set up when the switch is off", async () => {
      sshAgentEnabled$.next(false);
      client.getEnvironment.mockResolvedValue(
        automaticEnvironment({ agentEnabled: false, agentRunning: false, socketAddress: null }),
      );
      await create({}, { skipIntro: false });

      await click("#ssh-agent-setup_button_intro-set-up");

      expect(client.restartAgent).not.toHaveBeenCalled();
      expect(view()).toBe("attention");
    });

    it("opens the help article from Learn more and stays on the intro", async () => {
      await create({}, { skipIntro: false });
      await click("#ssh-agent-setup_button_intro-learn-more");

      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(SSH_AGENT_HELP_URL);
      expect(view()).toBe("intro");
    });

    it.each([
      ["a plan with something to change", () => undefined],
      [
        "a plan with a conflict",
        () => client.getPlan.mockResolvedValue(plan({ steps: [plan().steps[1]] })),
      ],
    ])("is skipped when opened on the review, with %s", async (_name, arrange) => {
      arrange();
      await create({ startAt: SshAgentSetupStartAt.Review }, { skipIntro: false });

      expect(view()).toBe("choose");
      expect(query("[data-testid='ssh-agent-setup-intro']")).toBeNull();
      expect(client.apply).not.toHaveBeenCalled();
      expect(client.verify).not.toHaveBeenCalled();
    });

    it("still shows the problem first when opened on the review and the agent is down", async () => {
      client.getEnvironment.mockResolvedValue(
        automaticEnvironment({ agentRunning: false, socketAddress: null }),
      );
      await create({ startAt: SshAgentSetupStartAt.Review }, { skipIntro: false });

      expect(view()).toBe("attention");
    });

    it("starts at the intro when opened to connect", async () => {
      await create({ startAt: SshAgentSetupStartAt.Connect }, { skipIntro: false });

      expect(view()).toBe("intro");
    });

    it("is skipped when opened on the check", async () => {
      await create({ startAt: SshAgentSetupStartAt.Verify }, { skipIntro: false });

      expect(client.verify).toHaveBeenCalledTimes(1);
      expect(view()).toBe("success");
    });
  });

  describe("views and focus", () => {
    it("has one dialog with a fixed title, and focuses each view's heading", async () => {
      await create({}, { skipIntro: false });
      expect(queryAll("bit-dialog")).toHaveLength(1);
      expect(text("[data-testid='bit-dialog-title']")).toContain("sshAgentSetupTitle");
      expect(focused()).toContain("ssh-agent-setup_text_intro");

      focusSpy.mockClear();
      await click("#ssh-agent-setup_button_intro-set-up");

      expect(queryAll("bit-dialog")).toHaveLength(1);
      expect(focused()).toContain("ssh-agent-setup_text_choose");
      expect(query("#ssh-agent-setup_button_apply")?.hasAttribute("cdkFocusInitial")).toBe(true);
    });

    it("shows one spinner view with a disabled Cancel while working", async () => {
      let finish: (value: SshAgentVerifyResult) => void = () => undefined;
      client.verify.mockReturnValue(new Promise<SshAgentVerifyResult>((r) => (finish = r)));
      client.apply.mockResolvedValue([]);
      await create();
      await apply();

      expect(view()).toBe("working");
      expect(text("[data-testid='ssh-agent-setup-working']")).toBe("sshAgentSetupWorking");
      expect(query("#ssh-agent-setup_button_cancel")?.getAttribute("aria-disabled")).toBe("true");

      finish(allOk);
      await settle();
      expect(view()).toBe("success");
    });

    it("sets initial focus on the heading while working, so the Close button is not focused", async () => {
      client.verify.mockReturnValue(new Promise<SshAgentVerifyResult>(() => undefined));
      client.apply.mockResolvedValue([]);
      await create();
      await apply();

      expect(view()).toBe("working");
      expect(queryAll("[cdkFocusInitial]")).toEqual([
        query("[data-testid='ssh-agent-setup-working']"),
      ]);
      expect(query("[bitDialogContent] > div")?.classList.contains("tw-min-h-60")).toBe(true);
    });

    it("sizes the content to the view once loaded", async () => {
      await create();

      expect(view()).toBe("choose");
      expect(query("[bitDialogContent] > div")?.classList.contains("tw-min-h-60")).toBe(false);
    });
  });

  describe("review with a conflict", () => {
    it("titles the review Switch to Bitwarden", async () => {
      await create();
      expect(text("[data-testid='bit-dialog-title']")).toContain("sshAgentSetupSwitchButton");
    });

    it("shows the choice with Bitwarden selected and one line per file", async () => {
      await create();

      expect(view()).toBe("choose");
      expect(radio("bitwarden")?.checked).toBe(true);
      expect(radio("current")?.checked).toBe(false);
      expect(
        queryAll("[data-testid='ssh-agent-setup-change-list'] li").map((li) =>
          li.textContent?.trim().replace(/\s+/g, " "),
        ),
      ).toEqual([
        "sshAgentSetupChangeAddSshConfig",
        "sshAgentSetupChangeReplaceShell",
        "sshAgentSetupChangeBlocked sshAgentSetupBlockedSymlink",
      ]);
    });

    describe("values in messages", () => {
      beforeEach(() => {
        i18nService.t.mockImplementation((key: string, p1?: string | number) =>
          p1 != null ? `${key}|${p1}` : key,
        );
      });

      const choiceTexts = () =>
        queryAll(
          "[data-testid='ssh-agent-setup-choice'] bit-label, [data-testid='ssh-agent-setup-choice'] bit-hint",
        ).map((el) => el.textContent?.trim());

      it("passes the path to every review bullet", async () => {
        await create();

        expect(
          queryAll("[data-testid='ssh-agent-setup-change-list'] li").map((li) =>
            li.textContent?.trim().replace(/\s+/g, " "),
          ),
        ).toEqual([
          "sshAgentSetupChangeAddSshConfig|~/.ssh/config",
          "sshAgentSetupChangeReplaceShell|~/.zshrc",
          "sshAgentSetupChangeBlocked|~/.bashrc sshAgentSetupBlockedSymlink",
        ]);
      });

      it("passes the other agent's name to the choice when exactly one is known", async () => {
        client.getEnvironment.mockResolvedValue(
          automaticEnvironment({ otherAgents: ["1Password"] }),
        );
        await create();

        expect(choiceTexts()).toEqual(
          expect.arrayContaining([
            "sshAgentSetupChoiceBitwardenHint|1Password",
            "sshAgentSetupChoiceCurrent|1Password",
          ]),
        );
      });

      it.each([[[]], [["1Password", "Secretive"]]])(
        "passes a generic name to the choice when the other agent is %j",
        async (otherAgents) => {
          i18nService.t.mockImplementation((key: string, p1?: string | number) =>
            key === "sshAgentSetupYourCurrentAgent" ? "your current agent" : `${key}|${p1}`,
          );
          client.getEnvironment.mockResolvedValue(automaticEnvironment({ otherAgents }));
          await create();

          expect(choiceTexts()).toEqual(
            expect.arrayContaining([
              "sshAgentSetupChoiceBitwardenHint|your current agent",
              "sshAgentSetupChoiceCurrent|your current agent",
            ]),
          );
        },
      );
    });

    it("lists a blocked file with its reason in the same list, not in a callout", async () => {
      await create();

      expect(text("[data-testid='ssh-agent-setup-change-bashrc']")).toContain(
        "sshAgentSetupBlockedSymlink",
      );
      expect(query("bit-callout")).toBeNull();
    });

    it("applies only the plan id and the selected step ids, never the blocked file", async () => {
      client.apply.mockResolvedValue([]);
      await create();
      await apply();

      expect(client.apply).toHaveBeenCalledWith("plan-1", ["ssh-config", "zshrc"]);
    });

    it("leaves the conflicting file out when the current agent is kept", async () => {
      client.apply.mockResolvedValue([]);
      await create();
      await choose("current");
      await apply();

      expect(client.apply).toHaveBeenCalledWith("plan-1", ["ssh-config"]);
    });

    it("turns the primary button into Done when nothing is selected", async () => {
      client.getPlan.mockResolvedValue(plan({ steps: [plan().steps[1], plan().steps[2]] }));
      await create();
      await choose("current");

      expect(text("#ssh-agent-setup_button_done")).toBe("done");
      await click("#ssh-agent-setup_button_done");
      expect(client.apply).not.toHaveBeenCalled();
      expect(dialogRef.close).toHaveBeenCalled();
    });

    describe("when the current agent is kept", () => {
      const hint = () =>
        text("#ssh-agent-setup_radio_current + bit-label ~ bit-hint") ||
        queryAll("[data-testid='ssh-agent-setup-choice'] bit-hint")[1]?.textContent?.trim();
      const lead = () => text("#ssh-agent-setup_text_choose");

      it("does not say that no file changes while another file still changes", async () => {
        await create();
        await choose("current");

        expect(hint()).toBe("sshAgentSetupChoiceCurrentHintOtherFiles");
        expect(lead()).toBe("sshAgentSetupChooseLead");
        expect(text("[data-testid='ssh-agent-setup-change-ssh-config']")).toBe(
          "sshAgentSetupChangeAddSshConfig",
        );
        expect(text("[data-testid='ssh-agent-setup-change-zshrc']")).toBe(
          "sshAgentSetupChangeLeave",
        );
        expect(text("#ssh-agent-setup_button_apply")).toBe("sshAgentSetupDialogSetUpButton");
        expect(query("#ssh-agent-setup_button_done")).toBeNull();
      });

      it("says that no file changes, and offers Done, when nothing else changes", async () => {
        client.getPlan.mockResolvedValue(plan({ steps: [plan().steps[1], plan().steps[2]] }));
        await create();

        expect(lead()).toBe("sshAgentSetupChooseLead");
        expect(hint()).toBe("sshAgentSetupChoiceCurrentHint");

        await choose("current");

        expect(lead()).toBe("sshAgentSetupNothingToChangeLead");
        expect(hint()).toBe("sshAgentSetupChoiceCurrentHint");
        expect(text("[data-testid='ssh-agent-setup-change-zshrc']")).toBe(
          "sshAgentSetupChangeLeave",
        );
        expect(text("#ssh-agent-setup_button_done")).toBe("done");
        expect(query("#ssh-agent-setup_button_apply")).toBeNull();
      });

      it("goes back to the update lead and Set up when Bitwarden is chosen again", async () => {
        client.getPlan.mockResolvedValue(plan({ steps: [plan().steps[1], plan().steps[2]] }));
        await create();
        await choose("current");
        await choose("bitwarden");

        expect(lead()).toBe("sshAgentSetupChooseLead");
        expect(text("#ssh-agent-setup_button_apply")).toBe("sshAgentSetupDialogSetUpButton");
      });
    });

    it("shows the exact changes without a toggle", async () => {
      await create();
      expect(query("#ssh-agent-setup-preview_button_details")).toBeNull();
      expect(query("[data-testid='ssh-agent-setup-details']")).not.toBeNull();
      expect(query("[data-testid='ssh-agent-setup-diff-ssh-config']")).not.toBeNull();
      expect(query("[data-testid='ssh-agent-setup-existing-zshrc']")).not.toBeNull();
    });

    it("closes from Cancel without verifying or changing anything", async () => {
      await create();
      await click("#ssh-agent-setup_button_cancel");

      expect(dialogRef.close).toHaveBeenCalled();
      expect(client.apply).not.toHaveBeenCalled();
      expect(client.verify).not.toHaveBeenCalled();
    });
  });

  describe("review without a conflict", () => {
    beforeEach(() => {
      client.getPlan.mockResolvedValue(plan({ steps: [plan().steps[0]] }));
    });

    it("keeps the setup title when there is no other agent to switch from", async () => {
      await create();
      expect(text("[data-testid='bit-dialog-title']")).toContain("sshAgentSetupTitle");
    });

    it("shows no choice and applies every file from the one button", async () => {
      client.apply.mockResolvedValue([]);
      await create();

      expect(query("[data-testid='ssh-agent-setup-choice']")).toBeNull();
      await apply();
      expect(client.apply).toHaveBeenCalledWith("plan-1", ["ssh-config"]);
      expect(client.verify).toHaveBeenCalledTimes(1);
      expect(view()).toBe("success");
    });
  });

  describe("success", () => {
    it("shows the success message and only Done", async () => {
      client.apply.mockResolvedValue([]);
      await create();
      await apply();

      expect(view()).toBe("success");
      expect(text("#ssh-agent-setup_text_success")).toBe("sshAgentSetupVerifyAllSetTitle");
      expect(query("bit-callout")).toBeNull();
      expect(query("#ssh-agent-setup_button_retry")).toBeNull();
      await click("#ssh-agent-setup_button_done");
      expect(dialogRef.close).toHaveBeenCalled();
    });
  });

  describe("needs attention", () => {
    const expectAttention = (
      title: string,
      body: (string | undefined)[],
      facts: (string | undefined)[][] = [],
    ) => {
      expect(view()).toBe("attention");
      expect(queryAll("bit-callout")).toHaveLength(1);
      expect(text("[data-testid='ssh-agent-setup-attention']")).toContain(title);
      expect(attentionBody()).toEqual(body);
      expect(attentionFacts()).toEqual(facts);
      expect(text("#ssh-agent-setup_button_retry")).toBe("tryAgain");
      expect(text("#ssh-agent-setup_button_close")).toBe("close");
      expect(focused()).toContain("ssh-agent-setup_text_attention");
    };

    it("covers a setup that could not load, and retries into the intro", async () => {
      client.getPlan.mockRejectedValueOnce(new Error("boom"));
      await create({}, { skipIntro: false });

      expectAttention("sshAgentSetupAttentionLoadFailedTitle", ["sshAgentSetupDetailLoadFailed"]);
      await click("#ssh-agent-setup_button_retry");
      expect(view()).toBe("intro");
    });

    it("covers an agent that is off", async () => {
      client.getEnvironment.mockResolvedValue(
        automaticEnvironment({ agentEnabled: false, agentRunning: false, socketAddress: null }),
      );
      await create();

      expectAttention("sshAgentSetupAgentOffTitle", ["sshAgentSetupDetailAgentOff"]);
    });

    it("covers an agent that could not start, with the error class and address", async () => {
      client.getEnvironment.mockResolvedValue(
        automaticEnvironment({
          agentRunning: false,
          socketAddress: null,
          startErrorCode: "address-in-use",
        }),
      );
      await create();

      expectAttention(
        "sshAgentSetupAttentionStartAddressInUseTitle",
        ["sshAgentSetupDetailStartAddressInUse"],
        [
          ["sshAgentSetupFactError", "address-in-use"],
          ["sshAgentSetupFactAddress", "/Users/test/.bitwarden-ssh-agent.sock"],
        ],
      );
    });

    it("moves on to the review when the agent is up after Try again", async () => {
      client.getEnvironment.mockResolvedValueOnce(
        automaticEnvironment({ agentRunning: false, socketAddress: null }),
      );
      await create({ startAt: SshAgentSetupStartAt.Review });
      expect(view()).toBe("attention");

      await click("#ssh-agent-setup_button_retry");
      expect(view()).toBe("choose");
    });

    it("starts the agent on Try again, so an agent that was blocked comes up once the other app quit", async () => {
      client.getEnvironment.mockResolvedValue(
        automaticEnvironment({
          agentRunning: false,
          socketAddress: null,
          startErrorCode: "address-in-use",
        }),
      );
      await create({ startAt: SshAgentSetupStartAt.Review });
      expect(view()).toBe("attention");
      expect(client.restartAgent).not.toHaveBeenCalled();

      // The other app quit, so starting works now.
      client.restartAgent.mockImplementation(async () => {
        client.getEnvironment.mockResolvedValue(automaticEnvironment());
        return automaticEnvironment();
      });
      await click("#ssh-agent-setup_button_retry");

      expect(client.restartAgent).toHaveBeenCalledTimes(1);
      expect(view()).toBe("choose");
    });

    it("stays on the address in use problem when the agent still can't start on Try again", async () => {
      const inUse = automaticEnvironment({
        agentRunning: false,
        socketAddress: null,
        startErrorCode: "address-in-use",
      });
      client.getEnvironment.mockResolvedValue(inUse);
      client.restartAgent.mockResolvedValue(inUse);
      await create({ startAt: SshAgentSetupStartAt.Review });
      await click("#ssh-agent-setup_button_retry");

      expect(client.restartAgent).toHaveBeenCalledTimes(1);
      expect(view()).toBe("attention");
      expect(text("[data-testid='ssh-agent-setup-attention']")).toContain(
        "sshAgentSetupAttentionStartAddressInUseTitle",
      );
    });

    it("does not start the agent on Try again when the switch is off", async () => {
      sshAgentEnabled$.next(false);
      client.getEnvironment.mockResolvedValue(
        automaticEnvironment({ agentEnabled: false, agentRunning: false, socketAddress: null }),
      );
      await create();
      await click("#ssh-agent-setup_button_retry");

      expect(client.restartAgent).not.toHaveBeenCalled();
      expect(view()).toBe("attention");
    });

    it("does not start the agent on Try again for a problem that isn't the agent", async () => {
      client.getPlan.mockResolvedValue(plan({ steps: [plan().steps[2]] }));
      await create();
      await click("#ssh-agent-setup_button_retry");

      expect(client.restartAgent).not.toHaveBeenCalled();
    });

    it("stays on the problem when the agent is still down after Try again", async () => {
      client.getEnvironment.mockResolvedValue(
        automaticEnvironment({ agentRunning: false, socketAddress: null }),
      );
      await create();
      await click("#ssh-agent-setup_button_retry");

      expect(view()).toBe("attention");
    });

    it("covers files Bitwarden won't change when there is nothing else to change", async () => {
      client.getPlan.mockResolvedValue(plan({ steps: [plan().steps[2]] }));
      await create();

      expectAttention(
        "sshAgentSetupAttentionBlockedTitle",
        ["sshAgentSetupBlockedTitle", "sshAgentSetupBlockedSymlink"],
        [["sshAgentSetupFactFile", "~/.bashrc"]],
      );
      expect(client.apply).not.toHaveBeenCalled();
    });

    it("covers a file that changed after the preview, without verifying, and retries into the review", async () => {
      client.apply.mockResolvedValue([
        {
          stepId: "ssh-config",
          status: SshAgentSetupStepStatus.Failed,
          errorCode: "changed-since-preview",
        },
      ]);
      await create();
      await apply();

      expectAttention(
        "sshAgentSetupFileChangedTitle",
        ["sshAgentSetupDetailFileChanged"],
        [["sshAgentSetupFactFile", "~/.ssh/config"]],
      );
      expect(client.verify).not.toHaveBeenCalled();
      await click("#ssh-agent-setup_button_retry");
      expect(view()).toBe("choose");
      expect(client.getPlan).toHaveBeenCalledTimes(2);
    });

    it("treats an expired plan like a changed file", async () => {
      client.apply.mockResolvedValue([
        { stepId: "ssh-config", status: SshAgentSetupStepStatus.Failed, errorCode: "plan-expired" },
      ]);
      await create();
      await apply();

      expectAttention(
        "sshAgentSetupFileChangedTitle",
        ["sshAgentSetupDetailFileChanged"],
        [["sshAgentSetupFactFile", "~/.ssh/config"]],
      );
    });

    it("covers a file that could not be saved, with the error class", async () => {
      client.apply.mockResolvedValue([
        {
          stepId: "zshrc",
          status: SshAgentSetupStepStatus.Failed,
          errorCode: "write-failed",
          writeErrorClass: "read-only",
        },
      ]);
      await create();
      await apply();

      expectAttention(
        "sshAgentSetupAttentionWriteFailedTitle",
        ["sshAgentSetupDetailWriteReadOnly"],
        [
          ["sshAgentSetupFactFile", "~/.zshrc"],
          ["sshAgentSetupFactError", "read-only"],
        ],
      );
    });

    it("covers a blocked result from apply", async () => {
      client.apply.mockResolvedValue([
        {
          stepId: "zshrc",
          status: SshAgentSetupStepStatus.Failed,
          errorCode: "blocked",
          blockedReasonKey: "sshAgentSetupBlockedOwner",
        },
      ]);
      await create();
      await apply();

      expectAttention(
        "sshAgentSetupAttentionBlockedTitle",
        ["sshAgentSetupBlockedTitle", "sshAgentSetupBlockedOwner"],
        [["sshAgentSetupFactFile", "~/.zshrc"]],
      );
    });

    it("sets a blocked file's reason close under its line, and the details apart from the text", async () => {
      client.getPlan.mockResolvedValue(plan({ steps: [plan().steps[2]] }));
      await create();

      const paragraphs = queryAll("[data-testid='ssh-agent-setup-attention-body']");
      expect(paragraphs.map((p) => p.classList.contains("-tw-mt-1"))).toEqual([false, true]);
      expect(
        query("[data-testid='ssh-agent-setup-technical-details']")?.parentElement?.className,
      ).toContain("tw-mt-3");
    });

    it("covers an apply that threw", async () => {
      client.apply.mockRejectedValue(new Error("boom"));
      await create();
      await apply();

      expectAttention("sshAgentSetupAttentionApplyFailedTitle", ["sshAgentSetupDetailApplyFailed"]);
    });

    it("covers a check that could not run, and checks again on Try again", async () => {
      client.apply.mockResolvedValue([]);
      client.verify.mockRejectedValueOnce(new Error("boom"));
      await create();
      await apply();

      expectAttention("sshAgentSetupAttentionCheckFailedTitle", ["sshAgentSetupDetailCheckFailed"]);
      await click("#ssh-agent-setup_button_retry");
      expect(client.verify).toHaveBeenCalledTimes(2);
      expect(view()).toBe("success");
    });

    it.each<[string, SshAgentVerifyResult, string, string[], string[][], "choose" | "success"]>([
      [
        "an agent that does not answer",
        { ...allOk, agent: SshAgentVerifyOutcome.Unreachable, details: { socketAddress: "/s" } },
        "sshAgentSetupVerifyNoResponseTitle",
        ["sshAgentSetupDetailNotResponding"],
        [["sshAgentSetupFactAddress", "/s"]],
        "success",
      ],
      [
        "ssh using another agent",
        {
          ...allOk,
          sshClient: SshAgentVerifyOutcome.OtherAgent,
          details: { identityAgent: "/tmp/other.sock" },
        },
        "sshAgentSetupVerifySshOtherAgentTitle",
        ["sshAgentSetupDetailSshOtherAgent"],
        [["sshAgentSetupFactIdentityAgent", "/tmp/other.sock"]],
        "choose",
      ],
      [
        "new terminals using another agent",
        {
          ...allOk,
          shell: SshAgentVerifyOutcome.OtherAgent,
          details: { overrideFile: "~/.zshrc", overrideLine: 5 },
        },
        "sshAgentSetupAttentionShellOtherAgentTitle",
        ["sshAgentSetupDetailShellOtherAgent"],
        [
          ["sshAgentSetupFactFile", "~/.zshrc"],
          ["sshAgentSetupFactLine", "5"],
        ],
        "success",
      ],
      [
        "new terminals that are not connected",
        { ...allOk, shell: SshAgentVerifyOutcome.NotConfigured },
        "sshAgentSetupVerifyShellNotConnectedTitle",
        ["sshAgentSetupDetailShellNotConnected"],
        [],
        "choose",
      ],
      [
        "ssh that is not connected",
        { ...allOk, sshClient: SshAgentVerifyOutcome.NotConfigured },
        "sshAgentSetupVerifySshNotConnectedTitle",
        ["sshAgentSetupDetailNotConnected"],
        [],
        "choose",
      ],
      [
        "a connection check that could not run",
        { ...allOk, sshClient: SshAgentVerifyOutcome.Unreachable },
        "sshAgentSetupAttentionCheckFailedTitle",
        ["sshAgentSetupDetailCheckFailed"],
        [],
        "success",
      ],
    ])(
      "covers %s with its own headline, and Try again goes to the %s view",
      async (_name, result, title, body, facts, afterRetry) => {
        client.verify.mockResolvedValueOnce(result);
        client.apply.mockResolvedValue([]);
        await create();
        await apply();

        expectAttention(title, body, facts);
        await click("#ssh-agent-setup_button_retry");
        expect(view()).toBe(afterRetry);
      },
    );

    it("reports only the first problem", async () => {
      client.verify.mockResolvedValueOnce({
        agent: SshAgentVerifyOutcome.Unreachable,
        sshClient: SshAgentVerifyOutcome.OtherAgent,
        shell: SshAgentVerifyOutcome.NotConfigured,
      });
      client.apply.mockResolvedValue([]);
      await create();
      await apply();

      expectAttention(
        "sshAgentSetupVerifyNoResponseTitle",
        ["sshAgentSetupDetailNotResponding"],
        [["sshAgentSetupFactAddress", "/Users/test/.bitwarden-ssh-agent.sock"]],
      );
    });

    it("reports a switched-off agent when the check could not run", async () => {
      client.getEnvironment.mockResolvedValue(automaticEnvironment({ agentEnabled: false }));
      client.verify.mockResolvedValueOnce({
        agent: SshAgentVerifyOutcome.NotChecked,
        sshClient: SshAgentVerifyOutcome.NotChecked,
        shell: SshAgentVerifyOutcome.NotChecked,
      });
      await create({ startAt: SshAgentSetupStartAt.Verify }, { skipIntro: false });

      expectAttention("sshAgentSetupAgentOffTitle", ["sshAgentSetupDetailAgentOff"]);
    });

    it("shows prose in the regular font and only the values of the details in monospace", async () => {
      client.getEnvironment.mockResolvedValue(
        automaticEnvironment({
          agentRunning: false,
          socketAddress: null,
          startErrorCode: "permission-denied",
        }),
      );
      await create();

      const monospace = (el: Element | null) => el?.className.includes("tw-font-mono");
      queryAll("[data-testid='ssh-agent-setup-attention-body']").forEach((p) =>
        expect(monospace(p)).toBe(false),
      );
      expect(monospace(query("[data-testid='ssh-agent-setup-technical-details'] dt"))).toBe(false);
      expect(monospace(query("[data-testid='ssh-agent-setup-technical-details'] dd"))).toBe(true);
    });

    describe("restart", () => {
      const startFailed = (overrides: Partial<SshAgentSetupEnvironment> = {}) =>
        client.getEnvironment.mockResolvedValue(
          automaticEnvironment({
            agentRunning: false,
            socketAddress: null,
            startErrorCode: "bridge-failed",
            ...overrides,
          }),
        );

      const buttonType = (selector: string) =>
        fixture.debugElement.query(By.css(selector)).injector.get(BaseButtonDirective).buttonType();

      it.each([
        ["bridge-failed", "restart"],
        ["address-in-use", "retry"],
      ] as const)(
        "makes %s's %s button the only primary, as its body says",
        async (startErrorCode, primary) => {
          startFailed({ startErrorCode });
          await create();

          const restart = buttonType("#ssh-agent-setup_button_restart");
          const retry = buttonType("#ssh-agent-setup_button_retry");
          expect(restart).toBe(primary === "restart" ? "primary" : "secondary");
          expect(retry).toBe(primary === "retry" ? "primary" : "secondary");
          expect(buttonType("#ssh-agent-setup_button_close")).toBe("secondary");
        },
      );

      it.each(["bridge-failed", "address-in-use"] as const)(
        "offers Restart Bitwarden for %s, and relaunches the app from it",
        async (startErrorCode) => {
          startFailed({ startErrorCode });
          client.restartApp.mockResolvedValue(true);
          await create();

          expect(text("#ssh-agent-setup_button_restart")).toBe("sshAgentSetupRestartApp");
          expect(query("#ssh-agent-setup_button_retry")).not.toBeNull();
          expect(query("#ssh-agent-setup_button_close")).not.toBeNull();

          await click("#ssh-agent-setup_button_restart");

          expect(client.restartApp).toHaveBeenCalledTimes(1);
          expect(query("[data-testid='ssh-agent-setup-restart-failed']")).toBeNull();
        },
      );

      it.each(["permission-denied", "unknown"] as const)(
        "offers no restart for %s, which a restart does not fix",
        async (startErrorCode) => {
          startFailed({ startErrorCode });
          await create();

          expect(query("#ssh-agent-setup_button_restart")).toBeNull();
          expect(query("#ssh-agent-setup_button_retry")).not.toBeNull();
        },
      );

      it("offers no restart on the Mac App Store, which can't relaunch itself", async () => {
        startFailed({ packaging: "mas" });
        await create();

        expect(query("#ssh-agent-setup_button_restart")).toBeNull();
      });

      it.each([
        ["resolves false", () => client.restartApp.mockResolvedValue(false)],
        ["rejects", () => client.restartApp.mockRejectedValue(new Error("boom"))],
      ])(
        "tells the user to quit and open Bitwarden when the restart %s",
        async (_name, arrange) => {
          startFailed();
          arrange();
          await create();
          await click("#ssh-agent-setup_button_restart");

          expect(text("[data-testid='ssh-agent-setup-restart-failed']")).toBe(
            "sshAgentSetupAttentionRestartFailed",
          );
          expect(query("#ssh-agent-setup_button_restart")).toBeNull();
          expect(text("#ssh-agent-setup_button_retry")).toBe("tryAgain");
          expect(view()).toBe("attention");
        },
      );
    });

    it("closes the dialog from Close", async () => {
      client.getPlan.mockRejectedValue(new Error("boom"));
      await create({}, { skipIntro: false });
      await click("#ssh-agent-setup_button_close");

      expect(dialogRef.close).toHaveBeenCalled();
    });
  });

  describe("guided", () => {
    const guidedEnvironment = (overrides: Partial<SshAgentSetupEnvironment> = {}) =>
      automaticEnvironment({ mode: SshAgentSetupMode.Guided, ...overrides });

    it("shows the instruction, the command with Copy, and what it does and how to undo it on Windows", async () => {
      client.getEnvironment.mockResolvedValue(
        guidedEnvironment({ platform: "windows", socketAddress: "\\\\.\\pipe\\openssh-ssh-agent" }),
      );
      client.getPlan.mockResolvedValue(
        plan({
          steps: [],
          guidedCommands: [
            {
              id: "windows-disable-openssh-agent",
              command: "Get-Service ssh-agent | Stop-Service",
              descriptionKey: "sshAgentSetupGuidedCommandWindowsDisableOpenSshAgent",
            },
          ],
        }),
      );
      await create();

      expect(view()).toBe("guided");
      expect(text("[data-testid='ssh-agent-setup-guided-lead']")).toBe(
        "sshAgentSetupGuidedLeadWindows",
      );
      expect(
        text("[data-testid='ssh-agent-setup-command-windows-disable-openssh-agent']"),
      ).toContain("Get-Service ssh-agent | Stop-Service");
      expect(text("[data-testid='ssh-agent-setup-guided-about']")).toBe(
        "sshAgentSetupGuidedAboutWindows",
      );
      expect(query("app-ssh-agent-setup-preview")).toBeNull();
      expect(text("#ssh-agent-setup_button_guided-done")).toBe("sshAgentSetupGuidedDoneButton");
      expect(text("#ssh-agent-setup_button_cancel")).toBe("cancel");

      query<HTMLButtonElement>(
        "#ssh-agent-setup-guided_button_copy-windows-disable-openssh-agent",
      )?.click();
      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(
        "Get-Service ssh-agent | Stop-Service",
      );
    });

    it("uses the same view on the Mac App Store, with a line per shell", async () => {
      client.getEnvironment.mockResolvedValue(guidedEnvironment({ packaging: "mas" }));
      client.getPlan.mockResolvedValue(
        plan({
          steps: [],
          guidedCommands: [
            {
              id: "posix-export",
              command: "export SSH_AUTH_SOCK='/s'",
              descriptionKey: "sshAgentSetupGuidedCommandPosixExport",
            },
            {
              id: "fish-export",
              command: "set -gx SSH_AUTH_SOCK '/s'",
              descriptionKey: "sshAgentSetupGuidedCommandFishExport",
            },
          ],
        }),
      );
      await create();

      expect(view()).toBe("guided");
      expect(text("[data-testid='ssh-agent-setup-guided-lead']")).toBe(
        "sshAgentSetupGuidedLeadShell",
      );
      expect(text("[data-testid='ssh-agent-setup-command-posix-export']")).toContain(
        "sshAgentSetupGuidedCmdShellProfile",
      );
      expect(text("[data-testid='ssh-agent-setup-command-fish-export']")).toContain(
        "sshAgentSetupGuidedCmdFish",
      );
      expect(text("[data-testid='ssh-agent-setup-guided-about']")).toBe(
        "sshAgentSetupGuidedAboutShell",
      );
    });

    it("never applies anything, and checks the setup on I've done it", async () => {
      client.getEnvironment.mockResolvedValue(guidedEnvironment());
      client.getPlan.mockResolvedValue(plan({ steps: [], guidedCommands: [] }));
      await create();
      await click("#ssh-agent-setup_button_guided-done");

      expect(client.apply).not.toHaveBeenCalled();
      expect(client.verify).toHaveBeenCalledTimes(1);
      expect(view()).toBe("success");
    });

    it("goes back to the commands when the check finds Bitwarden is not connected", async () => {
      client.getEnvironment.mockResolvedValue(guidedEnvironment());
      client.getPlan.mockResolvedValue(plan({ steps: [], guidedCommands: [] }));
      client.verify.mockResolvedValueOnce({ ...allOk, shell: SshAgentVerifyOutcome.NotConfigured });
      await create();
      await click("#ssh-agent-setup_button_guided-done");
      expect(view()).toBe("attention");

      await click("#ssh-agent-setup_button_retry");
      expect(view()).toBe("guided");
    });
  });
});
