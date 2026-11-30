import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { ConnectAgentDialogComponent } from "./connect-agent-dialog/connect-agent-dialog.component";
import { ConnectAgentComponent } from "./connect-agent.component";

describe("ConnectAgentComponent", () => {
  let fixture: ComponentFixture<ConnectAgentComponent>;
  let dialogService: MockProxy<DialogService>;
  let clientSetup: jest.Mock;
  let originalIpc: unknown;

  function render(agentEnabled: boolean): HTMLElement {
    fixture = TestBed.createComponent(ConnectAgentComponent);
    fixture.componentRef.setInput("agentEnabled", agentEnabled);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(async () => {
    dialogService = mock<DialogService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    clientSetup = jest.fn();
    originalIpc = (global as any).ipc;
    (global as any).ipc = { autofill: { agentAccess: { clientSetup } } };

    await TestBed.configureTestingModule({
      imports: [ConnectAgentComponent],
      providers: [
        { provide: I18nService, useValue: i18nService },
        { provide: DialogService, useValue: dialogService },
      ],
    })
      .overrideComponent(ConnectAgentComponent, {
        set: { imports: [I18nPipe], schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();
  });

  afterEach(() => {
    (global as any).ipc = originalIpc;
  });

  it("hides itself while agent access is off", () => {
    const el = render(true);
    expect(el.hasAttribute("hidden")).toBe(false);

    fixture.componentRef.setInput("agentEnabled", false);
    fixture.detectChanges();

    expect(el.hasAttribute("hidden")).toBe(true);
  });

  it("shows only the label, description and Set up button", () => {
    const el = render(true);

    expect(el.querySelector("#connect-agent_text_label")?.textContent).toBe(
      "agentAccessConnectAgent",
    );
    expect(el.textContent).toContain("agentAccessConnectAgentDesc");
    expect(el.querySelector("#connect-agent_button_toggle")?.textContent?.trim()).toBe(
      "agentAccessSetupButton",
    );
    expect(el.querySelector("bit-disclosure")).toBeNull();
    expect(el.querySelector("pre")).toBeNull();
  });

  it("does not look up the client on its own", () => {
    render(true);

    expect(clientSetup).not.toHaveBeenCalled();
  });

  it("opens the Connect an agent dialog from Set up", () => {
    const el = render(true);

    el.querySelector<HTMLButtonElement>("#connect-agent_button_toggle")!.click();

    expect(dialogService.open).toHaveBeenCalledTimes(1);
    expect(dialogService.open).toHaveBeenCalledWith(ConnectAgentDialogComponent);
  });
});
