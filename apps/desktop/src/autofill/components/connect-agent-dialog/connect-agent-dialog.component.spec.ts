import { ComponentFixture, TestBed } from "@angular/core/testing";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { SYSTEM_THEME_OBSERVABLE } from "@bitwarden/angular/services/injection-tokens";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { DialogRef } from "@bitwarden/components";

import { AgentClientSetup } from "../../models/agent-client-setup";

import {
  BITWARDEN_DOWNLOAD_URL,
  ConnectAgentDialogComponent,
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
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let clientSetup: jest.Mock<Promise<AgentClientSetup>>;
  let originalIpc: unknown;

  const query = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
    fixture.nativeElement.querySelector(selector);
  const text = (selector: string) => query(selector)?.textContent?.trim() ?? "";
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

  beforeEach(async () => {
    dialogRef = mock<DialogRef<void>>();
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

  describe("setup", () => {
    it("opens straight on the setup, with no intro step", async () => {
      await create();

      expect(query("[data-testid='connect-agent-intro']")).toBeNull();
      expect(query("[data-testid='connect-agent-setup']")).not.toBeNull();
      expect(text("[data-testid='bit-dialog-title']")).toContain("agentAccessConnectAgent");
      expect(text("#connect-agent-dialog_button_done")).toBe("done");
    });

    it("chooses no agent until the user picks one, and shows a placeholder", async () => {
      await create();

      expect((fixture.componentInstance as any).agentControl.value).toBeNull();
      expect(query("[data-testid='agent-setup-snippet']")).toBeNull();
      expect(text("bit-select")).toContain("agentAccessSelectAgent");
    });

    it("has only a Done button, with no Back or Cancel", async () => {
      await create();
      await pick("claude-code");

      const ids = Array.from(
        fixture.nativeElement.querySelectorAll("[bitDialogFooter] button, button[bitButton]"),
      )
        .map((el) => (el as HTMLElement).id)
        .filter((id) => id.startsWith("connect-agent-dialog_button"));
      expect(ids).toEqual(["connect-agent-dialog_button_done"]);
    });

    it("puts the instruction under the label and above the command", async () => {
      await create();
      await pick("claude-code");

      const label = query("#connect-agent_text_instruction")!;
      const instructions = query("[data-testid='agent-setup-instructions']")!;
      const block = query("[data-testid='agent-setup-claude-code']")!;
      expect(label.compareDocumentPosition(instructions) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(instructions.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(query("pre")?.className).toContain("tw-text-sm");
    });

    it("shows the Claude Code command first, in one block with a Terminal label", async () => {
      await create();
      await pick("claude-code");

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
      await pick("claude-code");

      const options = (fixture.componentInstance as any).agentOptions.map(
        (o: { label: string }) => o.label,
      );
      expect(options).toEqual(["Claude Code", "Codex", "Cursor", "agentAccessOtherAgentName"]);
    });

    it("keeps the command text whole, wrapping at spaces only and scrolling a capped block", async () => {
      await create();
      await pick("claude-code");

      expect(query("pre")?.className).toContain("tw-whitespace-pre-wrap");
      expect(query("pre")?.className).toContain("tw-break-normal");
      expect(query("pre")?.className).not.toContain("tw-break-all");
      expect(query("[data-testid='agent-setup-claude-code']")?.className).toContain(
        "tw-overflow-auto",
      );
      expect(query("pre")?.querySelectorAll("wbr").length).toBe(0);
      expect(query("[data-testid='agent-setup-claude-code']")?.className).toContain("tw-max-h-48");
    });

    it("tells the user what to do with the command, with no prompt link", async () => {
      await create();
      await pick("claude-code");

      expect(text("[data-testid='agent-setup-instructions']")).toBe("agentAccessStepCommand");
      expect(query("#connect-agent_button_copy-prompt")).toBeNull();
      expect(query("[data-testid='agent-setup-next-steps']")).toBeNull();
    });

    it("tells the user which file to add a config agent's snippet to", async () => {
      await create();

      await pick("cursor");

      expect(text("[data-testid='agent-setup-instructions']")).toBe("agentAccessStepFile");
    });

    it("tells the user to use their agent's MCP settings when no file is known", async () => {
      await create();

      await pick("other");

      expect(text("[data-testid='agent-setup-instructions']")).toBe("agentAccessStepConfig");
    });

    it("switches the snippet when another agent is picked", async () => {
      await create();

      await pick("codex");

      expect(snippetText()).toBe(`codex mcp add bitwarden -- '${macPath}' mcp`);
      expect(query("[data-testid='agent-setup-codex']")).not.toBeNull();
    });

    it("shows a config block labelled with its file for Cursor", async () => {
      await create();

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

      await pick("other");

      expect(text("#connect-agent_text_instruction")).toBe("agentAccessLabelMcp");
      expect(query("[data-testid='agent-setup-file']")).toBeNull();
      expect(JSON.parse(snippetText()!).mcpServers.bitwarden.args).toEqual(["mcp"]);
    });

    it("shows a labelled Copy button", async () => {
      await create();
      await pick("claude-code");

      expect(buttonText("#connect-agent_button_copy")).toBe("copy");
    });

    it("copies the selected snippet with clipboard history allowed and says Copied in place", async () => {
      await create();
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
      await pick("claude-code");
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
      await pick("cursor");

      clickNow("#connect-agent_button_copy");

      expect(text("[data-testid='agent-setup-copied-status']")).toBe("agentAccessConfigCopied");
    });

    it("offers a PowerShell and a Command Prompt command on Windows, each with its own Copy", async () => {
      const path = "C:\\Program Files\\Bitwarden\\bw-access.exe";
      await create({ status: "found", path, windows: true });
      await pick("claude-code");

      expect(text("#connect-agent_text_instruction-powershell")).toBe("agentAccessLabelPowerShell");
      expect(text("#connect-agent_text_instruction-cmd")).toBe("agentAccessLabelCommandPrompt");
      expect(text("[data-testid='agent-setup-claude-code-powershell']")).toContain(`'${path}'`);
      expect(text("[data-testid='agent-setup-claude-code-cmd']")).toContain(`"${path}"`);

      clickNow("#connect-agent_button_copy-cmd");

      expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(
        expect.stringContaining(`"${path}"`),
        { allowHistory: true },
      );
      expect(buttonText("#connect-agent_button_copy-cmd")).toBe("agentAccessCopied");
      expect(buttonText("#connect-agent_button_copy-powershell")).toBe("copy");
    });

    it("labels Windows config blocks by file", async () => {
      await create({ status: "found", path: "C:\\Bitwarden\\bw-access.exe", windows: true });
      await pick("cursor");

      expect(text("#connect-agent_text_instruction")).toBe("~/.cursor/mcp.json");
    });

    it("closes from Done", async () => {
      await create();

      await click("#connect-agent-dialog_button_done");

      expect(dialogRef.close).toHaveBeenCalled();
    });
  });

  describe("states", () => {
    it("puts a missing file in the title with one plain sentence, Download and Close", async () => {
      await create({ status: "notFound", path: macPath, windows: false });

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

    it("explains an install whose path is not stable, with Download and Close", async () => {
      await create({ status: "unsupported", reason: "unstablePath" });

      expect(text("[data-testid='bit-dialog-title']")).toBe("agentAccessUnstablePathTitle");
      expect(text("[data-testid='agent-setup-unsupported']")).toBe("agentAccessUnstablePathBody");
      expect(query("pre")).toBeNull();
      expect(query("#connect-agent-dialog_button_download")).not.toBeNull();
      expect(query("#connect-agent-dialog_button_close")).not.toBeNull();
    });

    it("puts the Mac App Store limit in the title with a Download button and Close", async () => {
      await create({ status: "unsupported", reason: "macAppStore" });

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
      await pick("codex");

      expect(clientSetup).toHaveBeenCalledTimes(1);
    });
  });

  describe("focus", () => {
    it("moves focus to the heading when the lookup answers", async () => {
      const focusSpy = jest.spyOn(HTMLElement.prototype, "focus");
      const focused = () =>
        focusSpy.mock.contexts.map((el) => (el as HTMLElement).id).filter(Boolean);
      let resolve: (setup: AgentClientSetup) => void = () => undefined;
      clientSetup.mockReturnValue(new Promise((r) => (resolve = r)));
      fixture = TestBed.createComponent(ConnectAgentDialogComponent);
      fixture.detectChanges();
      await settle();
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
      [{ status: "unsupported", reason: "macAppStore" }, "connect-agent-dialog_text_unsupported"],
    ] as [AgentClientSetup, string][])("focuses the callout for %o", async (setup, headingId) => {
      const focusSpy = jest.spyOn(HTMLElement.prototype, "focus");
      await create(setup);

      expect(focusSpy.mock.contexts.map((el) => (el as HTMLElement).id)).toContain(headingId);
      focusSpy.mockRestore();
    });

    it("focuses the error title when the lookup fails", async () => {
      clientSetup.mockRejectedValue(new Error("ipc failed"));
      const focusSpy = jest.spyOn(HTMLElement.prototype, "focus");
      fixture = TestBed.createComponent(ConnectAgentDialogComponent);
      fixture.detectChanges();
      await settle();

      expect(focusSpy.mock.contexts.map((el) => (el as HTMLElement).id)).toContain(
        "connect-agent-dialog_text_error",
      );
      focusSpy.mockRestore();
    });

    it("does not touch the dialog or reject when the lookup answers after it was destroyed", async () => {
      const unhandled = jest.fn();
      process.on("unhandledRejection", unhandled);
      let resolve: (setup: AgentClientSetup) => void = () => undefined;
      clientSetup.mockReturnValue(new Promise((r) => (resolve = r)));
      fixture = TestBed.createComponent(ConnectAgentDialogComponent);
      fixture.detectChanges();
      await settle();

      fixture.destroy();
      resolve(found);
      await new Promise((r) => setTimeout(r));
      await new Promise((r) => setTimeout(r));

      expect(unhandled).not.toHaveBeenCalled();
      expect((fixture.componentInstance as any).setup().status).toBe("loading");
      process.off("unhandledRejection", unhandled);
    });

    it("also stays quiet when the lookup fails after the dialog was destroyed", async () => {
      const unhandled = jest.fn();
      process.on("unhandledRejection", unhandled);
      let reject: (error: Error) => void = () => undefined;
      clientSetup.mockReturnValue(new Promise((_, r) => (reject = r)));
      fixture = TestBed.createComponent(ConnectAgentDialogComponent);
      fixture.detectChanges();

      fixture.destroy();
      reject(new Error("ipc failed"));
      await new Promise((r) => setTimeout(r));
      await new Promise((r) => setTimeout(r));

      expect(unhandled).not.toHaveBeenCalled();
      process.off("unhandledRejection", unhandled);
    });

    it("puts the initial focus attribute on the primary action", async () => {
      await create();

      expect(query("#connect-agent-dialog_button_done")?.hasAttribute("cdkFocusInitial")).toBe(
        true,
      );
    });

    it("marks the heading as focusable but outside the tab order", async () => {
      await create();

      expect(query("#connect-agent-dialog_text_setup")?.getAttribute("tabindex")).toBe("-1");
    });
  });
});
