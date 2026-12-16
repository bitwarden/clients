import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DIALOG_DATA, DialogRef, ToastService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { AgentSendLinkComponent, AgentSendLinkParams } from "./approve-agent-send-link.component";

describe("AgentSendLinkComponent", () => {
  const link = "https://vault.example.com/#/send/abc123/def456";
  let fixture: ComponentFixture<AgentSendLinkComponent>;
  let dialogRef: { close: jest.Mock };
  const platformUtilsService = mock<PlatformUtilsService>();
  const toastService = mock<ToastService>();

  async function render(params: Partial<AgentSendLinkParams> = {}) {
    dialogRef = { close: jest.fn() };
    const i18n = mock<I18nService>();
    i18n.t.mockImplementation((key: string, ...args: (string | undefined)[]) =>
      args.some((a) => a != null) ? `${key}(${args.filter((a) => a != null).join(",")})` : key,
    );
    const testBed = TestBed.configureTestingModule({
      imports: [AgentSendLinkComponent],
      providers: [
        { provide: I18nService, useValue: i18n },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: ToastService, useValue: toastService },
        {
          provide: DIALOG_DATA,
          useValue: { name: "Wi-Fi", link, hasPassword: false, ...params },
        },
        { provide: DialogRef, useValue: dialogRef },
      ],
    });
    testBed.overrideComponent(AgentSendLinkComponent, {
      set: { imports: [I18nPipe], schemas: [NO_ERRORS_SCHEMA] },
    });
    await testBed.compileComponents();
    fixture = TestBed.createComponent(AgentSendLinkComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const byId = (root: HTMLElement, id: string) =>
    root.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  beforeEach(() => jest.clearAllMocks());

  it("shows the link and the Send's name", async () => {
    const root = await render();

    expect(byId(root, "agent-send-link-value")?.textContent?.trim()).toBe(link);
    expect(byId(root, "agent-send-link-intro")?.textContent).toContain(
      "agentAccessSendLinkCreated",
    );
    expect(root.textContent?.split("Wi-Fi").length).toBe(2);
    const badge = root.querySelector("[bitBadge]");
    expect(badge?.textContent?.trim()).toBe("agentAccessUnverifiedValue");
    expect(badge?.previousElementSibling?.textContent).toContain("Wi-Fi");
    const note = byId(root, "agent-send-link-note")?.textContent;
    expect(note).toContain("agentAccessSendLinkShareNote");
    expect(note).not.toContain("agentAccessSendLinkCreated");
  });

  it("does not mention a password for an open Send", async () => {
    expect(byId(await render(), "agent-send-link-password")).toBeNull();
  });

  it("mentions the password for a protected Send", async () => {
    expect(byId(await render({ hasPassword: true }), "agent-send-link-password")).not.toBeNull();
  });

  it("copies the link and says so", async () => {
    const root = await render();

    byId(root, "agent-send-link-copy")?.click();

    expect(platformUtilsService.copyToClipboard).toHaveBeenCalledWith(link);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success" }),
    );
  });

  it("closes without copying", async () => {
    const root = await render();

    byId(root, "agent-send-link-close")?.click();

    expect(dialogRef.close).toHaveBeenCalled();
    expect(platformUtilsService.copyToClipboard).not.toHaveBeenCalled();
  });
});
