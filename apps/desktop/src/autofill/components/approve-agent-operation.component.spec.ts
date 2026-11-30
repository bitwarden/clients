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
    signer: { kind: "developerId", id: "TEAM1", organization: "Anthropic PBC", valid: true },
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
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    jest.advanceTimersByTime(advance);
    fixture.detectChanges();
    jest.useRealTimers();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => {
    fixture.nativeElement.remove();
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

      expect(text(el, "[data-testid=agent-operation-developer]")).toBe("Anthropic PBC");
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
  });

  describe("answers", () => {
    it("allows without remembering by default", async () => {
      const el = await render(params(verifiedApp));

      byId(el, "approve-agent-operation_button_allow").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, remember: false });
    });

    it("denies", async () => {
      const el = await render(params(verifiedApp));

      byId(el, "approve-agent-operation_button_deny").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: false });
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

    it("offers the box and says what it covers when ticked", async () => {
      const el = await render(params(verifiedApp));

      expect(el.querySelector("#approve-agent-operation_input_remember")).not.toBeNull();
      expect(text(el, "[data-testid=agent-operation-note]")).toContain("agentAccessOperationOnce");

      tick(el);

      expect(text(el, "[data-testid=agent-operation-note]")).toBe(
        "agentAccessOperationRememberScope(Anthropic PBC)",
      );
    });

    it("returns the choice when the user ticks it", async () => {
      const el = await render(params(verifiedApp));
      tick(el);

      byId(el, "approve-agent-operation_button_allow").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, remember: true });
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

      byId(el, "approve-agent-operation_button_allow").click();

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, remember: false });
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

      expect(dialogRef.close).toHaveBeenCalledWith({ approved: true, remember: false });
    });
  });

  it("shows no warning for an ordinary request from a verified app", async () => {
    const el = await render(params(verifiedApp));

    expect(el.querySelector("[data-testid=agent-operation-danger-warning]")).toBeNull();
  });
});
