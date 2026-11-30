import { ComponentFixture, TestBed } from "@angular/core/testing";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { SYSTEM_THEME_OBSERVABLE } from "@bitwarden/angular/services/injection-tokens";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";

import { AgentClientSetup } from "../../models/agent-client-setup";

import {
  AGENT_ACCESS_HELP_URL,
  BITWARDEN_DOWNLOAD_URL,
  ConnectAgentDialogComponent,
  ConnectAgentDialogData,
} from "./connect-agent-dialog.component";

// bit-dialog and the toggle group observe layout; JSDOM implements neither observer.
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

describe("ConnectAgentDialogComponent", () => {
  const macPath = "/Applications/Bitwarden.app/Contents/MacOS/bw-access";
  const found: AgentClientSetup = { status: "found", path: macPath, windows: false };

  let fixture: ComponentFixture<ConnectAgentDialogComponent>;
  let dialogRef: MockProxy<DialogRef<void>>;
  let dialogData: ConnectAgentDialogData | null;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let clientSetup: jest.Mock<Promise<AgentClientSetup>>;
  let originalIpc: unknown;

  const query = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
    fixture.nativeElement.querySelector(selector);
  const text = (selector: string) => query(selector)?.textContent?.trim() ?? "";
  const dialog = () => query("[data-testid='connect-agent-dialog']")!;
  const snippetText = () => query("[data-testid='agent-setup-snippet'] pre")?.textContent;
  const buttonText = (selector: string) => text(selector);

  /** Lets the setup lookup resolve and the view catch up. */
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };
  /** Clicks without waiting for the 2 second "Copied" timer, which whenStable would wait out. */
  const clickNow = (selector: string) => {
    query<HTMLButtonElement>(selector)!.click();
    fixture.detectChanges();
  };
  const click = async (selector: string) => {
    query<HTMLButtonElement>(selector)!.click();
    await settle();
  };
  /** Picks an agent in the dropdown by id. */
  const pick = async (id: string) => {
    (fixture.componentInstance as any).agentControl.setValue(id);
    await settle();
  };

  const create = async (setup: AgentClientSetup | Promise<AgentClientSetup> = found) => {
    clientSetup.mockReturnValue(Promise.resolve(setup));
    fixture = TestBed.createComponent(ConnectAgentDialogComponent);
    fixture.detectChanges();
    await settle();
  };
  const openSetup = () => click("#connect-agent-dialog_button_intro-set-up");

  beforeEach(async () => {
    dialogRef = mock<DialogRef<void>>();
    dialogData = null;
    platformUtilsService = mock<PlatformUtilsService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    clientSetup = jest.fn();
    originalIpc = (global as any).ipc;
    (global as any).ipc = { autofill: { agentAccess: { clientSetup } } };

    await TestBed.configureTestingModule({
      imports: [ConnectAgentDialogComponent, NoopAnimationsModule],
      providers: [
        { provide: DialogRef, useValue: dialogRef },
        { provide: DIALOG_DATA, useFactory: () => dialogData },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        {
          provide: ThemeStateService,
          useValue: { selectedTheme$: new BehaviorSubject(ThemeTypes.Light) },
        },
        { provide: SYSTEM_THEME_OBSERVABLE, useValue: new BehaviorSubject(ThemeTypes.Light) },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    (global as any).ipc = originalIpc;
  });

  describe("intro layout and cancel", () => {
    it("puts Learn more in the body under the text, not in the footer", async () => {
      await create();

      const learnMore = query("#connect-agent-dialog_button_intro-learn-more")!;
      expect(learnMore.closest("[bitDialogContent]")).not.toBeNull();
      expect(learnMore.closest("[bitDialogFooter]")).toBeNull();
      const paragraph = query("#connect-agent-dialog_text_intro")!;
      expect(
        paragraph.compareDocumentPosition(learnMore) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it("offers Close, not Cancel, when opened from the Set up row", async () => {
      await create();

      expect(text("#connect-agent-dialog_button_intro-cancel")).toBe("close");
      await click("#connect-agent-dialog_button_intro-cancel");
      expect(dialogRef.close).toHaveBeenCalled();
      fixture.destroy();
      expect(dialogRef.close).toHaveBeenCalledTimes(1);
    });

    describe("opened by switching agent access on", () => {
      let onCancel: jest.Mock;

      beforeEach(() => {
        onCancel = jest.fn();
        dialogData = { enabling: true, onCancel };
      });

      it("labels the button Cancel and closes the dialog", async () => {
        await create();

        expect(text("#connect-agent-dialog_button_intro-cancel")).toBe("cancel");
        await click("#connect-agent-dialog_button_intro-cancel");
        expect(dialogRef.close).toHaveBeenCalled();
      });

      it("switches agent access back off when it closes on the intro", async () => {
        await create();

        fixture.destroy();

        expect(onCancel).toHaveBeenCalledTimes(1);
      });

      it("keeps agent access on once the user has moved past the intro", async () => {
        await create();
        await openSetup();

        fixture.destroy();

        expect(onCancel).not.toHaveBeenCalled();
      });

      it("treats going back to the intro and closing as a cancel", async () => {
        await create();
        await openSetup();
        await click("#connect-agent-dialog_button_back");

        fixture.destroy();

        expect(onCancel).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe("intro", () => {
    it("opens on the intro with Set up and Learn more", async () => {
      await create();

      expect(dialog().dataset.view).toBe("intro");
      expect(text("[data-testid='bit-dialog-title']")).toContain("agentAccessConnectAgent");
      expect(text("#connect-agent-dialog_text_intro")).toBe("agentAccessIntroLine");
      const img = query<HTMLImageElement>("[data-testid='connect-agent-intro'] img");
      expect(img?.getAttribute("src")).toBe("images/agent-access/connect-agent-intro.light.png");
      expect(img?.getAttribute("alt")).toBe("");
      expect(img?.getAttribute("aria-hidden")).toBe("true");
      expect(query("bit-svg")).toBeNull();
      expect(text("#connect-agent-dialog_button_intro-set-up")).toBe("agentAccessSetupButton");
      expect(text("#connect-agent-dialog_button_intro-learn-more")).toBe("learnMore");
      expect(query("#connect-agent-dialog_button_intro-learn-more")?.hasAttribute("bitLink")).toBe(
        true,
      );
      expect(query("[data-testid='connect-agent-intro'] img")?.className).not.toContain(
        "tw-max-h-48",
      );
      expect(query("pre")).toBeNull();
    });

    it("moves to the setup view from Set up", async () => {
      await create();

      await openSetup();

      expect(dialog().dataset.view).toBe("setup");
      expect(query("[data-testid='connect-agent-intro']")).toBeNull();
      expect(query("[data-testid='connect-agent-setup']")).not.toBeNull();
      expect(text("#connect-agent-dialog_button_done")).toBe("done");
    });

    it("opens the help article from Learn more and stays on the intro", async () => {
      await create();

      await click("#connect-agent-dialog_button_intro-learn-more");

      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(AGENT_ACCESS_HELP_URL);
      expect(dialog().dataset.view).toBe("intro");
    });
  });

  describe("setup", () => {
    it("shows the Claude Code command first, in one block with a Terminal label", async () => {
      await create();
      await openSetup();

      expect(snippetText()).toBe(
        `claude mcp add --transport stdio --scope user bitwarden -- '${macPath}' mcp`,
      );
      expect(query("[data-testid='agent-setup-claude-code']")).not.toBeNull();
      expect(text("#connect-agent_text_instruction")).toBe("agentAccessLabelTerminal");
      expect(query("[data-testid='agent-setup-merge']")).toBeNull();
      expect(query("[data-testid='agent-setup-verify']")).toBeNull();
      expect(query("[data-testid='agent-setup-prompt']")).toBeNull();
      expect(query("[data-testid='agent-setup-powershell']")).toBeNull();
    });

    it("offers every registered agent in the picker", async () => {
      await create();
      await openSetup();

      const options = (fixture.componentInstance as any).agentOptions.map(
        (o: { label: string }) => o.label,
      );
      expect(options).toEqual([
        "Claude Code",
        "Codex",
        "Gemini CLI",
        "Cursor",
        "agentAccessOtherAgentName",
      ]);
    });

    it("keeps the command text whole, wrapping at spaces only and scrolling a capped block", async () => {
      await create();
      await openSetup();

      expect(query("pre")?.className).toContain("tw-whitespace-pre-wrap");
      expect(query("pre")?.className).toContain("tw-break-normal");
      expect(query("pre")?.className).not.toContain("tw-break-all");
      expect(query("[data-testid='agent-setup-claude-code']")?.className).toContain(
        "tw-overflow-auto",
      );
      expect(query("pre")?.querySelectorAll("wbr").length).toBe(0);
      expect(query("[data-testid='agent-setup-claude-code']")?.className).toContain("tw-max-h-48");
      await pick("gemini-cli");
      expect(snippetText()).toBe(`gemini mcp add -s user bitwarden '${macPath}' mcp`);
    });

    it("tells the user what to do with the command, with no prompt link", async () => {
      await create();
      await openSetup();

      expect(text("[data-testid='agent-setup-instructions']")).toBe("agentAccessStepCommand");
      expect(query("#connect-agent_button_copy-prompt")).toBeNull();
      expect(query("[data-testid='agent-setup-next-steps']")).toBeNull();
    });

    it("tells the user which file to add a config agent's snippet to", async () => {
      await create();
      await openSetup();

      await pick("cursor");

      expect(text("[data-testid='agent-setup-instructions']")).toBe("agentAccessStepFile");
    });

    it("tells the user to use their agent's MCP settings when no file is known", async () => {
      await create();
      await openSetup();

      await pick("other");

      expect(text("[data-testid='agent-setup-instructions']")).toBe("agentAccessStepConfig");
    });

    it("switches the snippet when another agent is picked", async () => {
      await create();
      await openSetup();

      await pick("codex");

      expect(snippetText()).toBe(`codex mcp add bitwarden -- '${macPath}' mcp`);
      expect(query("[data-testid='agent-setup-codex']")).not.toBeNull();
    });

    it("shows a config block labelled with its file for Cursor", async () => {
      await create();
      await openSetup();

      await pick("cursor");

      expect(text("[data-testid='agent-setup-file']")).toBe("~/.cursor/mcp.json");
      expect(query("[data-testid='agent-setup-file']")?.tagName).toBe("CODE");
      expect(query("[data-testid='agent-setup-merge']")).toBeNull();
      expect(snippetText()!.split("\n").length).toBeLessThanOrEqual(5);
      expect(JSON.parse(snippetText()!)).toEqual({
        mcpServers: { bitwarden: { command: macPath, args: ["mcp"] } },
      });
    });

    it("shows a generic config block with an MCP settings label for other agents", async () => {
      await create();
      await openSetup();

      await pick("other");

      expect(text("#connect-agent_text_instruction")).toBe("agentAccessLabelMcp");
      expect(query("[data-testid='agent-setup-file']")).toBeNull();
      expect(JSON.parse(snippetText()!).mcpServers.bitwarden.args).toEqual(["mcp"]);
    });

    it("shows a labelled Copy button", async () => {
      await create();
      await openSetup();

      expect(buttonText("#connect-agent_button_copy")).toBe("copy");
    });

    it("copies the selected snippet with clipboard history allowed and says Copied in place", async () => {
      await create();
      await openSetup();
      await pick("codex");

      clickNow("#connect-agent_button_copy");

      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledTimes(1);
      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(
        `codex mcp add bitwarden -- '${macPath}' mcp`,
        { allowHistory: true },
      );
      expect(buttonText("#connect-agent_button_copy")).toBe("agentAccessCopied");
      expect(text("[data-testid='agent-setup-copied-status']")).toBe("agentAccessCommandCopied");
    });

    it("swaps the Copy label to Copied for a moment, then back, and resets on another agent", async () => {
      await create();
      await openSetup();
      jest.useFakeTimers();
      try {
        query<HTMLButtonElement>("#connect-agent_button_copy")!.click();
        fixture.detectChanges();
        expect(buttonText("#connect-agent_button_copy")).toBe("agentAccessCopied");

        jest.advanceTimersByTime(2000);
        fixture.detectChanges();
        expect(buttonText("#connect-agent_button_copy")).toBe("copy");

        query<HTMLButtonElement>("#connect-agent_button_copy")!.click();
        fixture.detectChanges();
        (fixture.componentInstance as any).agentControl.setValue("codex");
        fixture.detectChanges();
        expect(buttonText("#connect-agent_button_copy")).toBe("copy");
      } finally {
        jest.useRealTimers();
      }
    });

    it("announces a copied config block with its own status text", async () => {
      await create();
      await openSetup();
      await pick("cursor");

      clickNow("#connect-agent_button_copy");

      expect(text("[data-testid='agent-setup-copied-status']")).toBe("agentAccessConfigCopied");
    });

    it("labels Windows commands PowerShell, but config blocks by file", async () => {
      await create({ status: "found", path: "C:\\Bitwarden\\bw-access.exe", windows: true });
      await openSetup();

      expect(text("#connect-agent_text_instruction")).toBe("agentAccessLabelPowerShell");

      await pick("cursor");

      expect(text("#connect-agent_text_instruction")).toBe("~/.cursor/mcp.json");
    });

    it("puts Done first and Back as a secondary button after it", async () => {
      await create();
      await openSetup();

      const footer = Array.from(
        fixture.nativeElement.querySelectorAll("[data-testid='connect-agent-dialog'] button"),
      ).map((el) => (el as HTMLElement).id);
      expect(footer.indexOf("connect-agent-dialog_button_done")).toBeLessThan(
        footer.indexOf("connect-agent-dialog_button_back"),
      );
      const back = query("#connect-agent-dialog_button_back");
      expect(back?.hasAttribute("bitLink")).toBe(false);
      expect(back?.hasAttribute("bitButton")).toBe(true);
    });

    it("goes back to the intro from Back and can return to the setup", async () => {
      await create();
      await openSetup();

      await click("#connect-agent-dialog_button_back");

      expect(dialog().dataset.view).toBe("intro");
      expect(query("[data-testid='connect-agent-intro']")).not.toBeNull();

      await openSetup();
      expect(query("[data-testid='connect-agent-setup']")).not.toBeNull();
    });

    it("closes from Done", async () => {
      await create();
      await openSetup();

      await click("#connect-agent-dialog_button_done");

      expect(dialogRef.close).toHaveBeenCalled();
    });
  });

  describe("states", () => {
    it("puts a missing file in the title with one plain sentence, Download and Close", async () => {
      await create({ status: "notFound", path: macPath, windows: false });
      await openSetup();

      expect(text("[data-testid='bit-dialog-title']")).toBe("agentAccessFileMissingTitle");
      const view = text("[data-testid='agent-setup-not-found']");
      expect(view).toContain("agentAccessClientNotFound");
      expect(query("bit-callout")).toBeNull();
      expect(query("pre")).toBeNull();
      expect(query("#connect-agent-dialog_button_done")).toBeNull();
      expect(buttonText("#connect-agent-dialog_button_download")).toBe(
        "agentAccessDownloadBitwarden",
      );

      await click("#connect-agent-dialog_button_download");
      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(BITWARDEN_DOWNLOAD_URL);

      await click("#connect-agent-dialog_button_close");
      expect(dialogRef.close).toHaveBeenCalled();
    });

    it("shows the path in a wrapping code block, with a Copy button", async () => {
      await create({ status: "notFound", path: macPath, windows: false });
      await openSetup();

      expect(query("[data-testid='agent-setup-technical-details']")).toBeNull();
      expect(text("[data-testid='agent-setup-path']")).toBe(macPath);
      expect(query("[data-testid='agent-setup-path']")?.className).toContain("tw-break-all");
      expect(query("[data-testid='agent-setup-path']")?.tagName).toBe("CODE");

      clickNow("#connect-agent-dialog_button_copy-path");

      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(macPath, {
        allowHistory: true,
      });
      expect(buttonText("#connect-agent-dialog_button_copy-path")).toBe("agentAccessCopied");
    });

    it("puts the Mac App Store limit in the title with a Download button and Close", async () => {
      await create({ status: "unsupported" });
      await openSetup();

      expect(text("[data-testid='bit-dialog-title']")).toBe("agentAccessMacStoreTitle");
      expect(text("[data-testid='agent-setup-unsupported']")).toBe("agentAccessUnsupportedBody");
      expect(query("pre")).toBeNull();
      expect(buttonText("#connect-agent-dialog_button_download")).toBe(
        "agentAccessDownloadBitwarden",
      );
      expect(query("#connect-agent-dialog_button_close")).not.toBeNull();

      await click("#connect-agent-dialog_button_download");
      expect(platformUtilsService.launchUri).toHaveBeenCalledWith(BITWARDEN_DOWNLOAD_URL);
    });

    it("puts the failure in the title and offers Try again and Close when the lookup fails", async () => {
      clientSetup.mockRejectedValue(new Error("ipc failed"));
      fixture = TestBed.createComponent(ConnectAgentDialogComponent);
      fixture.detectChanges();
      await settle();
      await openSetup();

      expect(text("[data-testid='bit-dialog-title']")).toBe("agentAccessLoadFailedTitle");
      const view = text("[data-testid='connect-agent-error']");
      expect(view).toBe("agentAccessLoadFailedBody");
      expect(buttonText("#connect-agent-dialog_button_retry")).toBe("tryAgain");
      expect(query("#connect-agent-dialog_button_close")).not.toBeNull();
    });

    it("looks the setup up again from Try again and shows the steps when it works", async () => {
      clientSetup.mockRejectedValueOnce(new Error("ipc failed"));
      fixture = TestBed.createComponent(ConnectAgentDialogComponent);
      fixture.detectChanges();
      await settle();
      await openSetup();
      clientSetup.mockResolvedValueOnce(found);

      await click("#connect-agent-dialog_button_retry");

      expect(clientSetup).toHaveBeenCalledTimes(2);
      expect(query("[data-testid='connect-agent-error']")).toBeNull();
      expect(query("[data-testid='connect-agent-setup']")).not.toBeNull();
    });

    it("shows a spinner until the lookup answers", async () => {
      let resolve: (setup: AgentClientSetup) => void = () => undefined;
      clientSetup.mockReturnValue(new Promise((r) => (resolve = r)));
      fixture = TestBed.createComponent(ConnectAgentDialogComponent);
      fixture.detectChanges();
      await settle();
      await openSetup();

      expect(query("[data-testid='connect-agent-loading']")).not.toBeNull();
      expect(query("bit-spinner")).not.toBeNull();
      expect(query("#connect-agent-dialog_button_close")?.className).not.toContain("primary");
      expect(query("#connect-agent-dialog_button_close")?.getAttribute("buttonType")).toBe(
        "secondary",
      );

      resolve(found);
      await settle();

      expect(query("[data-testid='connect-agent-loading']")).toBeNull();
      expect(query("[data-testid='connect-agent-setup']")).not.toBeNull();
    });

    it("looks up the client once per dialog", async () => {
      await create();
      await openSetup();
      await pick("codex");

      expect(clientSetup).toHaveBeenCalledTimes(1);
    });
  });

  describe("focus", () => {
    it("moves focus to the new view's heading on every view change", async () => {
      const focusSpy = jest.spyOn(HTMLElement.prototype, "focus");
      const focused = () =>
        focusSpy.mock.contexts.map((el) => (el as HTMLElement).id).filter(Boolean);
      let resolve: (setup: AgentClientSetup) => void = () => undefined;
      clientSetup.mockReturnValue(new Promise((r) => (resolve = r)));
      fixture = TestBed.createComponent(ConnectAgentDialogComponent);
      fixture.detectChanges();
      await settle();
      expect(focused()).toContain("connect-agent-dialog_text_intro");

      focusSpy.mockClear();
      await openSetup();
      expect(focused()).toContain("connect-agent-dialog_text_loading");

      focusSpy.mockClear();
      resolve(found);
      await settle();
      expect(focused()).toContain("connect-agent-dialog_text_setup");
      focusSpy.mockRestore();
    });

    it.each([
      [
        { status: "notFound", path: macPath, windows: false },
        "connect-agent-dialog_text_not-found",
      ],
      [{ status: "unsupported" }, "connect-agent-dialog_text_unsupported"],
    ] as [AgentClientSetup, string][])("focuses the callout for %o", async (setup, headingId) => {
      await create(setup);
      const focusSpy = jest.spyOn(HTMLElement.prototype, "focus");

      await openSetup();

      expect(focusSpy.mock.contexts.map((el) => (el as HTMLElement).id)).toContain(headingId);
      focusSpy.mockRestore();
    });

    it("focuses the error title when the lookup fails", async () => {
      clientSetup.mockRejectedValue(new Error("ipc failed"));
      fixture = TestBed.createComponent(ConnectAgentDialogComponent);
      fixture.detectChanges();
      await settle();
      const focusSpy = jest.spyOn(HTMLElement.prototype, "focus");

      await openSetup();

      expect(focusSpy.mock.contexts.map((el) => (el as HTMLElement).id)).toContain(
        "connect-agent-dialog_text_error",
      );
      focusSpy.mockRestore();
    });

    it("puts the initial focus attribute on the primary action of each view", async () => {
      await create();
      expect(
        query("#connect-agent-dialog_button_intro-set-up")?.hasAttribute("cdkFocusInitial"),
      ).toBe(true);

      await openSetup();
      expect(query("#connect-agent-dialog_button_done")?.hasAttribute("cdkFocusInitial")).toBe(
        true,
      );
    });

    it("marks each view heading as focusable but outside the tab order", async () => {
      await create();
      expect(query("#connect-agent-dialog_text_intro")?.getAttribute("tabindex")).toBe("-1");

      await openSetup();
      expect(query("#connect-agent-dialog_text_setup")?.getAttribute("tabindex")).toBe("-1");
    });
  });
});
