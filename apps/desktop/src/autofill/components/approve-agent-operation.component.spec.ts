import { NgTemplateOutlet } from "@angular/common";
import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { AutofocusDirective, DIALOG_DATA, DialogRef } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { AgentOperationSummary } from "../models/agent-operation-summary";
import { AgentProcess } from "../models/agent-request";

import {
  ApproveAgentOperationComponent,
  ApproveAgentOperationParams,
} from "./approve-agent-operation.component";

/** Mirrors the component's delays before Allow can be used. */
const ALLOW_DELAY = 700;
const DANGER_DELAY = 2000;

describe("ApproveAgentOperationComponent", () => {
  const verifiedApp: AgentProcess = {
    name: "Claude Code",
    pid: 1,
    signer: { kind: "developerId", id: "TEAM1", organization: "Example Software Inc", valid: true },
  };
  const unverifiedApp: AgentProcess = { name: "Claude Code", pid: 1 };
  const summary: AgentOperationSummary = {
    severity: "info",
    title: "Allow an app to see an item?",
    rows: [
      { label: "Name", value: "GitHub" },
      { label: "Search", value: "git", fromAgent: true },
    ],
  };

  let fixture: ComponentFixture<ApproveAgentOperationComponent>;
  let dialogRef: { close: jest.Mock };

  const params = (
    app: AgentProcess,
    overrides: Partial<ApproveAgentOperationParams> = {},
  ): ApproveAgentOperationParams => ({
    requester: { app, chain: [app], bundledCli: true },
    summary,
    rememberable: true,
    deadline: Date.now() + 60_000,
    ...overrides,
  });

  async function render(data: ApproveAgentOperationParams, advance = ALLOW_DELAY) {
    fixture?.nativeElement.parentElement?.remove();
    TestBed.resetTestingModule();
    jest.useFakeTimers();
    dialogRef = { close: jest.fn() };
    const i18n = mock<I18nService>();
    i18n.t.mockImplementation((key: string, ...args: (string | undefined)[]) =>
      args.some((a) => a != null) ? `${key}(${args.filter((a) => a != null).join(",")})` : key,
    );
    const testBed = TestBed.configureTestingModule({
      imports: [ApproveAgentOperationComponent],
      providers: [
        { provide: I18nService, useValue: i18n },
        { provide: DIALOG_DATA, useValue: data },
        { provide: DialogRef, useValue: dialogRef },
      ],
    });
    testBed.overrideComponent(ApproveAgentOperationComponent, {
      set: {
        imports: [I18nPipe, NgTemplateOutlet, AutofocusDirective],
        schemas: [NO_ERRORS_SCHEMA],
      },
    });
    await testBed.compileComponents();
    fixture = TestBed.createComponent(ApproveAgentOperationComponent);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.appendChild(fixture.nativeElement);
    document.body.appendChild(dialog);
    fixture.detectChanges();
    jest.advanceTimersByTime(advance);
    fixture.detectChanges();
    jest.useRealTimers();
    return fixture.nativeElement as HTMLElement;
  }

  let hasFocus: jest.SpyInstance;
  beforeEach(() => {
    hasFocus = jest.spyOn(document, "hasFocus").mockReturnValue(true);
  });

  afterEach(() => {
    hasFocus.mockRestore();
    fixture.nativeElement.parentElement?.remove();
    jest.useRealTimers();
  });

  const text = (el: HTMLElement, selector: string) =>
    el.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim();
  const all = (el: HTMLElement, selector: string) =>
    Array.from(el.querySelectorAll(selector)).map((node) =>
      node.textContent?.replace(/\s+/g, " ").trim(),
    );
  const byId = (el: HTMLElement, id: string) => el.querySelector<HTMLButtonElement>(`#${id}`)!;

  it("shows the title and every row with its label", async () => {
    const el = await render(params(verifiedApp));

    expect(text(el, "[data-testid=agent-operation-title]")).toBe("Allow an app to see an item?");
    expect(all(el, "[data-testid=agent-operation-row]")).toEqual([
      expect.stringContaining("Name"),
      expect.stringContaining("Search"),
    ]);
    expect(all(el, "[data-testid=agent-operation-value]")).toEqual(["GitHub", "git"]);
  });

  it("marks only what the agent wrote as an unverified description", async () => {
    const el = await render(params(verifiedApp));

    const [name, search] = Array.from(el.querySelectorAll("[data-testid=agent-operation-row]"));
    expect(name.textContent).not.toContain("agentAccessUnverifiedValue");
    expect(search.textContent).toContain("agentAccessUnverifiedValue");
  });

  it("strips hidden and reordering characters from every value", async () => {
    const el = await render(
      params(verifiedApp, {
        summary: {
          ...summary,
          title: "Pay‮roll?",
          rows: [
            { label: "Name", value: "a​b‮c" },
            { label: "Change", before: "x‮", after: "y⁦" },
          ],
        },
      }),
    );

    expect(text(el, "[data-testid=agent-operation-title]")).toBe("Payroll?");
    expect(all(el, "[data-testid=agent-operation-value]")).toEqual(["abc"]);
    expect(text(el, "[data-testid=agent-operation-before]")).toBe("x");
    expect(text(el, "[data-testid=agent-operation-after]")).toBe("y");
  });

  it("shows a change as before and after", async () => {
    const el = await render(
      params(verifiedApp, {
        summary: { ...summary, rows: [{ label: "Name", before: "Old", after: "New" }] },
      }),
    );

    expect(text(el, "[data-testid=agent-operation-before]")).toBe("Old");
    expect(text(el, "[data-testid=agent-operation-after]")).toBe("New");
    expect(el.querySelector("[data-testid=agent-operation-value]")).toBeNull();
  });

  describe("a masked value", () => {
    const masked = () =>
      params(verifiedApp, {
        summary: { ...summary, rows: [{ label: "Password", value: "hunter2", masked: true }] },
      });

    it("shows dots, and the value only after it is revealed", async () => {
      const el = await render(masked());

      expect(text(el, "[data-testid=agent-operation-value]")).toBe("••••••••");
      expect(el.textContent).not.toContain("hunter2");

      el.querySelector<HTMLButtonElement>("[data-testid=agent-operation-reveal]")!.click();
      fixture.detectChanges();
      expect(text(el, "[data-testid=agent-operation-value]")).toBe("hunter2");

      el.querySelector<HTMLButtonElement>("[data-testid=agent-operation-reveal]")!.click();
      fixture.detectChanges();
      expect(text(el, "[data-testid=agent-operation-value]")).toBe("••••••••");
    });
  });

  describe("requester", () => {
    it("shows a verified developer without a warning", async () => {
      const el = await render(params(verifiedApp));

      expect(text(el, "[data-testid=agent-operation-developer]")).toBe("Example Software Inc");
      expect(el.querySelector("[data-testid=agent-operation-unverified-warning]")).toBeNull();
      expect(text(el, "[data-testid=agent-operation-allow]")).toBe("agentAccessAllow");
    });

    it("warns about an unverified app and puts Don't allow first", async () => {
      const el = await render(params(unverifiedApp));

      expect(el.querySelector("[data-testid=agent-operation-unverified-warning]")).not.toBeNull();
      expect(text(el, "[data-testid=agent-operation-allow]")).toBe("agentAccessAllowAnyway");
      const buttons = Array.from(el.querySelectorAll("button[data-testid]")).map((b) =>
        b.getAttribute("data-testid"),
      );
      expect(buttons).toEqual(["agent-operation-deny", "agent-operation-allow"]);
    });

    describe("an Apple platform signer", () => {
      const python: AgentProcess = {
        name: "python3",
        pid: 1,
        signer: { kind: "platform", id: "com.apple.python3", organization: "Apple", valid: true },
      };

      it("gets the unverified treatment and its own badge", async () => {
        const el = await render(params(python));

        expect(text(el, "[data-testid=agent-operation-unverified-warning]")).toBe(
          "agentAccessSystemProgramWarning",
        );
        expect(text(el, "[data-testid=agent-operation-signer]")).toContain(
          "agentAccessSystemProgram",
        );
        expect(el.querySelector("[data-testid=agent-operation-developer]")).toBeNull();
        expect(text(el, "[data-testid=agent-operation-allow]")).toBe("agentAccessAllowAnyway");
        const buttons = Array.from(el.querySelectorAll("button[data-testid]")).map((b) =>
          b.getAttribute("data-testid"),
        );
        expect(buttons).toEqual(["agent-operation-deny", "agent-operation-allow"]);
      });
    });

    describe("the app name", () => {
      const lookalike: AgentProcess = { ...verifiedApp, name: "Claude Code" };

      it("is labelled as reported by the app unless the known-agent table matched", async () => {
        const el = await render(params(lookalike));

        expect(el.querySelector("[data-testid=agent-operation-name-reported]")).not.toBeNull();
      });

      it("shows the table name without the label when it matched", async () => {
        const app = { ...verifiedApp, name: "Totally Different" };
        const data = params(app);
        data.requester.agent = { id: "claude-code", name: "Claude Code" };
        const el = await render(data);

        expect(text(el, "[data-testid=agent-operation-signer]")).toContain("Claude Code");
        expect(text(el, "[data-testid=agent-operation-signer]")).not.toContain("Totally Different");
        expect(el.querySelector("[data-testid=agent-operation-name-reported]")).toBeNull();
      });

      it("ignores a known-agent match on an app that is not verified", async () => {
        const data = params(unverifiedApp);
        data.requester.agent = { id: "claude-code", name: "Claude Code" };
        data.requester.app = { ...unverifiedApp, name: "Imposter" };
        const el = await render(data);

        expect(text(el, "[data-testid=agent-operation-signer]")).toContain("Imposter");
        expect(el.querySelector("[data-testid=agent-operation-name-reported]")).not.toBeNull();
      });
    });
  });

  describe("answers", () => {
    it("allows without remembering by default", async () => {
      const el = await render(params(verifiedApp));

      byId(el, "approve-agent-operation_button_allow").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, rememberMs: undefined });
    });

    it("denies", async () => {
      const el = await render(params(verifiedApp));

      byId(el, "approve-agent-operation_button_deny").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: false });
    });

    it("does not start the delay until the window has focus", async () => {
      hasFocus.mockReturnValue(false);
      const el = await render(params(verifiedApp), ALLOW_DELAY * 2);
      expect(byId(el, "approve-agent-operation_button_allow").disabled).toBe(true);

      hasFocus.mockReturnValue(true);
      jest.useFakeTimers();
      window.dispatchEvent(new Event("focus"));
      jest.advanceTimersByTime(ALLOW_DELAY - 1);
      fixture.detectChanges();
      expect(byId(el, "approve-agent-operation_button_allow").disabled).toBe(true);

      jest.advanceTimersByTime(1);
      fixture.detectChanges();
      expect(byId(el, "approve-agent-operation_button_allow").disabled).toBe(false);
    });

    it("keeps Allow off until the delay has passed", async () => {
      const el = await render(params(verifiedApp), ALLOW_DELAY - 1);

      const allow = byId(el, "approve-agent-operation_button_allow");
      expect(allow.disabled).toBe(true);
      allow.click();
      expect(dialogRef.close).not.toHaveBeenCalled();
    });
  });

  describe("remembering", () => {
    const tick = (el: HTMLElement) => {
      const box = el.querySelector<HTMLInputElement>("#approve-agent-operation_input_remember")!;
      (fixture.componentInstance as any).form.controls.remember.setValue(true);
      fixture.detectChanges();
      return box;
    };

    const pick = (ms: number | null) => {
      (fixture.componentInstance as any).form.controls.rememberMs.setValue(ms);
      fixture.detectChanges();
    };

    it("offers the box and says what it covers when ticked", async () => {
      const el = await render(params(verifiedApp));

      expect(el.querySelector("#approve-agent-operation_input_remember")).not.toBeNull();
      expect(text(el, "[data-testid=agent-operation-note]")).toContain("agentAccessOperationOnce");

      tick(el);
      expect(text(el, "[data-testid=agent-operation-note]")).toBe(
        "agentAccessRememberPickDuration",
      );

      pick(900_000);
      expect(text(el, "[data-testid=agent-operation-note]")).toBe(
        "agentAccessOperationRememberScope(agentAccessRememberDuration15m,Example Software Inc)",
      );
    });

    it("shows the four durations, none selected, once ticked", async () => {
      const el = await render(params(verifiedApp));
      const groups = "[data-testid=agent-operation-remember-durations]";
      expect(el.querySelector(groups)).toBeNull();

      tick(el);

      const radios = Array.from(
        el.querySelectorAll<HTMLInputElement>(`${groups} input[type=radio]`),
      );
      expect(radios.map((r) => r.value)).toEqual(["300000", "900000", "1800000", "3600000"]);
      expect(radios.some((r) => r.checked)).toBe(false);
    });

    it("does not remember when ticked with no duration picked", async () => {
      const el = await render(params(verifiedApp));
      tick(el);

      byId(el, "approve-agent-operation_button_allow").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, rememberMs: undefined });
    });

    it("returns the choice when the user ticks it", async () => {
      const el = await render(params(verifiedApp));
      tick(el);
      pick(1_800_000);

      byId(el, "approve-agent-operation_button_allow").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, rememberMs: 1_800_000 });
    });

    it("does not offer the box when the request cannot be remembered", async () => {
      const el = await render(params(verifiedApp, { rememberable: false }));

      expect(el.querySelector("#approve-agent-operation_input_remember")).toBeNull();
    });

    it("does not offer the box to an unverified app, whatever was asked", async () => {
      const el = await render(params(unverifiedApp, { rememberable: true }));

      expect(el.querySelector("#approve-agent-operation_input_remember")).toBeNull();
    });

    it("never returns remember for an unverified app", async () => {
      const el = await render(params(unverifiedApp, { rememberable: true }));
      (fixture.componentInstance as any).form.controls.remember.setValue(true);
      (fixture.componentInstance as any).form.controls.rememberMs.setValue(900_000);

      byId(el, "approve-agent-operation_button_allow").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, rememberMs: undefined });
    });
  });

  describe("a request that asks for the master password", () => {
    it("says so before the user answers", async () => {
      const el = await render(params(verifiedApp, { summary: { ...summary, reprompts: true } }));

      expect(text(el, "[data-testid=agent-operation-note]")).toContain("agentAccessReprompt");
    });
  });

  describe("a destructive request", () => {
    const danger = () => params(verifiedApp, { summary: { ...summary, severity: "danger" } });

    it("warns, puts Don't allow first and uses a danger button", async () => {
      const el = await render(danger(), DANGER_DELAY);

      expect(el.querySelector("[data-testid=agent-operation-danger-warning]")).not.toBeNull();
      const buttons = Array.from(el.querySelectorAll("button[data-testid]")).map((b) =>
        b.getAttribute("data-testid"),
      );
      expect(buttons).toEqual(["agent-operation-deny", "agent-operation-allow"]);
    });

    it("keeps Allow off longer than an ordinary request", async () => {
      const el = await render(danger(), ALLOW_DELAY);

      expect(byId(el, "approve-agent-operation_button_allow").disabled).toBe(true);
    });

    it("lets Allow be used after the longer delay", async () => {
      const el = await render(danger(), DANGER_DELAY);

      byId(el, "approve-agent-operation_button_allow").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, rememberMs: undefined });
    });
  });

  describe("a request that needs typed confirmation", () => {
    const typed = () =>
      params(verifiedApp, { summary: { ...summary, confirmText: "Acme Corp", severity: "warn" } });

    const type = (el: HTMLElement, value: string) => {
      const input = el.querySelector<HTMLInputElement>(
        "[data-testid=agent-operation-confirm-input]",
      )!;
      input.value = value;
      input.dispatchEvent(new Event("input"));
      fixture.detectChanges();
    };

    it("keeps Allow off until the text is typed", async () => {
      const el = await render(typed());
      const allow = byId(el, "approve-agent-operation_button_allow");

      expect(allow.disabled).toBe(true);
      type(el, "Acme");
      expect(allow.disabled).toBe(true);
      type(el, "Acme Corp");
      expect(allow.disabled).toBe(false);
      allow.click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, rememberMs: undefined });
    });

    it("does not allow with the wrong text, however the dialog is used", async () => {
      const el = await render(typed());

      type(el, "acme corp");
      byId(el, "approve-agent-operation_button_allow").click();

      expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it("asks for no text when none is set", async () => {
      const el = await render(params(verifiedApp));

      expect(el.querySelector("[data-testid=agent-operation-confirm-input]")).toBeNull();
    });
  });

  const withRows = (
    rows: AgentOperationSummary["rows"],
    extra: Partial<AgentOperationSummary> = {},
  ) => params(verifiedApp, { summary: { ...summary, rows, ...extra } });
  const consequence = {
    kind: "consequence" as const,
    label: "What changes",
    value: "The item is deleted.",
  };
  const testId = (el: HTMLElement, id: string) => el.querySelector(`[data-testid=${id}]`);

  describe("the consequence", () => {
    it("is lifted out of the details card", async () => {
      const el = await render(withRows([{ label: "Name", value: "A" }, consequence]));

      expect(all(el, "[data-testid=agent-operation-consequence]")).toEqual([
        "The item is deleted.",
      ]);
      expect(all(el, "[data-testid=agent-operation-row]")).toEqual(["NameA"]);
      expect(testId(el, "agent-operation-danger-warning")).toBeNull();
    });

    it("stays an ordinary row when the agent supplied it", async () => {
      const el = await render(withRows([{ ...consequence, fromAgent: true }]));

      expect(testId(el, "agent-operation-consequence")).toBeNull();
      expect(all(el, "[data-testid=agent-operation-row]").length).toBe(1);
    });

    it("sits in a danger callout, next to the unverified warning", async () => {
      const el = await render(
        params(unverifiedApp, {
          summary: { ...summary, severity: "danger", rows: [consequence] },
        }),
        DANGER_DELAY,
      );

      expect(testId(el, "agent-operation-unverified-warning")).not.toBeNull();
      expect(text(el, "[data-testid=agent-operation-danger-warning]")).toContain(
        "The item is deleted.",
      );
      expect(el.querySelector("[data-testid=agent-operation-details]")).toBeNull();
    });

    it("sits in a warning callout for a warn request", async () => {
      const el = await render(withRows([consequence], { severity: "warn" }));

      expect(testId(el, "agent-operation-warn-warning")).not.toBeNull();
    });

    it("is a plain lead for an info request", async () => {
      const el = await render(withRows([consequence]));

      expect(testId(el, "agent-operation-consequence")).not.toBeNull();
      expect(testId(el, "agent-operation-warn-warning")).toBeNull();
      expect(testId(el, "agent-operation-danger-warning")).toBeNull();
    });

    it("falls back to the generic danger text when a danger request has none", async () => {
      const el = await render(withRows([{ label: "Name", value: "A" }], { severity: "danger" }));

      expect(text(el, "[data-testid=agent-operation-danger-warning]")).toContain(
        "agentAccessOperationDangerWarning",
      );
    });

    it("is read first by the dialog description, and the note alone without one", async () => {
      const withOne = await render(withRows([consequence]));
      expect(withOne.closest("[role=dialog]")!.getAttribute("aria-describedby")).toBe(
        "approve-agent-operation_consequence approve-agent-operation_note",
      );

      const without = await render(params(verifiedApp));
      expect(without.closest("[role=dialog]")!.getAttribute("aria-describedby")).toBe(
        "approve-agent-operation_note",
      );
    });
  });

  describe("what the app does not get", () => {
    const withheld = { kind: "withheld" as const, label: "x", value: "No password." };

    it("is lifted out of the details card", async () => {
      const el = await render(withRows([{ label: "Name", value: "A" }, consequence, withheld]));

      expect(all(el, "[data-testid=agent-operation-withheld]")).toEqual(["No password."]);
      expect(all(el, "[data-testid=agent-operation-row]")).toEqual(["NameA"]);
    });

    it("stays a marked row when the agent wrote it", async () => {
      const el = await render(withRows([{ ...withheld, fromAgent: true }]));

      expect(testId(el, "agent-operation-withheld")).toBeNull();
      expect(all(el, "[data-testid=agent-operation-row]").length).toBe(1);
      expect(testId(el, "agent-operation-row")!.textContent).toContain(
        "agentAccessUnverifiedValue",
      );
    });

    it("is read by the dialog description even without a consequence", async () => {
      const el = await render(withRows([withheld]));

      expect(el.closest("[role=dialog]")!.getAttribute("aria-describedby")).toBe(
        "approve-agent-operation_consequence approve-agent-operation_note",
      );
    });

    it("sits outside the danger callout", async () => {
      const el = await render(withRows([consequence, withheld], { severity: "danger" }));

      const callout = testId(el, "agent-operation-danger-warning")!;
      expect(callout.textContent).toContain(consequence.value);
      expect(callout.textContent).not.toContain("No password.");
      expect(callout.contains(testId(el, "agent-operation-withheld"))).toBe(false);
    });
  });

  describe("long content", () => {
    it("keeps the confirmation field and the note in the pinned decision block", async () => {
      const el = await render(
        params(verifiedApp, { summary: { ...summary, confirmText: "Acme", severity: "warn" } }),
      );

      const decision = testId(el, "agent-operation-decision")!;
      for (const id of [
        "agent-operation-confirm-input",
        "agent-operation-confirm-hint",
        "agent-operation-note",
      ]) {
        expect(decision.querySelector(`[data-testid=${id}]`)).not.toBeNull();
      }
    });

    it("wraps long names after separators without changing them", async () => {
      const el = await render(
        withRows([{ label: "Collections", values: ["Engineering/Platform/Reviews"] }], {
          confirmText: "Ops/Team",
        }),
      );

      const value = testId(el, "agent-operation-value")!;
      expect(value.querySelectorAll("wbr").length).toBe(3);
      expect(value.textContent!.trim()).toBe("Engineering/Platform/Reviews");
      expect(testId(el, "agent-operation-confirm-text")!.textContent!.trim()).toBe("Ops/Team");
      expect(testId(el, "agent-operation-values")!.className).not.toContain("tw-border-s-2");
    });

    it("gives the unverified warning a sentence-case title", async () => {
      const el = await render(params(unverifiedApp));

      expect(testId(el, "agent-operation-unverified-warning")!.getAttribute("title")).toBe(
        "agentAccessOperationUnverifiedTitle",
      );
    });
  });

  describe("the details card", () => {
    it("shows the legend only when a value came from the agent", async () => {
      const el = await render(params(verifiedApp));
      expect(testId(el, "agent-operation-unverified-legend")).not.toBeNull();

      const none = await render(withRows([{ label: "Name", value: "A" }]));
      expect(testId(none, "agent-operation-unverified-legend")).toBeNull();
    });

    it("shows a list of values as one row with a count", async () => {
      const el = await render(withRows([{ label: "Collections", values: ["A", "B", "C"] }]));

      expect(all(el, "[data-testid=agent-operation-row]").length).toBe(1);
      expect(all(el, "[data-testid=agent-operation-value]")).toEqual(["A", "B", "C"]);
      expect(text(el, "[data-testid=agent-operation-row] dt")).toBe("Collections3");
    });

    it("says so when a value is cut at the cap", async () => {
      const el = await render(withRows([{ label: "Notes", value: "x".repeat(4001) }]));

      expect(text(el, "[data-testid=agent-operation-shortened]")).toBe(
        "agentAccessShortened(4000)",
      );
      const short = await render(withRows([{ label: "Notes", value: "x".repeat(4000) }]));
      expect(testId(short, "agent-operation-shortened")).toBeNull();
    });
  });

  describe("the requester", () => {
    it("says so when the name was cut", async () => {
      const long = { ...verifiedApp, name: "n".repeat(200) };
      const el = await render(params(long));

      expect(text(el, "[data-testid=agent-operation-signer-shortened]")).toBe(
        "agentAccessShortened(64)",
      );
    });

    it("keeps the developer testid on the developer only", async () => {
      const el = await render(params(verifiedApp));

      expect(text(el, "[data-testid=agent-operation-developer]")).toBe("Example Software Inc");
    });
  });

  describe("typed confirmation hint", () => {
    it("explains why Allow is off, then goes away", async () => {
      const el = await render(
        params(verifiedApp, { summary: { ...summary, confirmText: "Acme", severity: "warn" } }),
      );
      const allow = byId(el, "approve-agent-operation_button_allow");
      const hint = el.querySelector("[data-testid=agent-operation-confirm-hint]")!;

      expect(hint.id).toBe("approve-agent-operation_confirm-hint");
      expect(allow.getAttribute("aria-describedby")).toBe(hint.id);
      expect(text(el, "[data-testid=agent-operation-confirm-text]")).toBe("Acme");
      expect(allow.getAttribute("type")).toBe("button");

      const input = el.querySelector<HTMLInputElement>(
        "[data-testid=agent-operation-confirm-input]",
      )!;
      input.value = "Acme";
      input.dispatchEvent(new Event("input"));
      fixture.detectChanges();

      expect(testId(el, "agent-operation-confirm-hint")).toBeNull();
      expect(allow.getAttribute("aria-describedby")).toBeNull();
    });
  });

  it("shows no warning for an ordinary request from a verified app", async () => {
    const el = await render(params(verifiedApp));

    expect(el.querySelector("[data-testid=agent-operation-danger-warning]")).toBeNull();
  });
});
