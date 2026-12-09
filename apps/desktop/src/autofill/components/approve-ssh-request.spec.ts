import { NO_ERRORS_SCHEMA, Pipe, PipeTransform } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DIALOG_DATA, DialogRef, DialogService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { ApproveSshRequestComponent, ApproveSshRequestParams } from "./approve-ssh-request";

describe("ApproveSshRequestComponent", () => {
  let fixture: ComponentFixture<ApproveSshRequestComponent>;

  const create = async (params: Partial<ApproveSshRequestParams> = {}) => {
    await TestBed.configureTestingModule({
      imports: [ApproveSshRequestComponent],
      providers: [
        {
          provide: DIALOG_DATA,
          useValue: {
            cipherName: "Example deploy key",
            applicationName: "ssh-keygen",
            isAgentForwarding: false,
            action: "sshkeyApprovalActionSign",
            ...params,
          },
        },
        { provide: DialogRef, useValue: mock<DialogRef<boolean>>() },
        { provide: I18nService, useValue: mock<I18nService>() },
      ],
    })
      .overrideComponent(ApproveSshRequestComponent, {
        remove: { imports: [I18nPipe] },
        add: { imports: [FakeI18nPipe] },
      })
      .overrideComponent(ApproveSshRequestComponent, { set: { schemas: [NO_ERRORS_SCHEMA] } })
      .compileComponents();
    fixture = TestBed.createComponent(ApproveSshRequestComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const text = (el: HTMLElement, testId: string) =>
    el.querySelector(`[data-testid='${testId}']`)?.textContent?.trim() ?? null;

  it("shows the key, the requesting app and the action in separate cards", async () => {
    const el = await create();

    expect(text(el, "ssh-approval-key-name")).toBe("Example deploy key");
    expect(text(el, "ssh-approval-app")).toBe("ssh-keygen");
    expect(text(el, "ssh-approval-action")).toContain("sshkeyApprovalActionSign");
    expect(text(el, "ssh-approval-origin")).toContain("sshkeyApprovalLocalBadge");
  });

  it("shows the key type and fingerprint when they are known", async () => {
    const el = await create({
      publicKey: "ssh-ed25519 AAAAC3Nz example",
      keyFingerprint: "SHA256:abc123",
    });

    expect(text(el, "ssh-approval-key-type")).toBe("Ed25519");
    expect(text(el, "ssh-approval-key-fingerprint")).toBe("SHA256:abc123");
  });

  it("omits the key type and fingerprint when they are unknown", async () => {
    const el = await create();

    expect(el.querySelector("[data-testid='ssh-approval-key-type']")).toBeNull();
    expect(el.querySelector("[data-testid='ssh-approval-key-fingerprint']")).toBeNull();
  });

  it("restores the request sentence for the action", async () => {
    const el = await create({ action: "sshkeyApprovalActionGitSign" });

    expect(text(el, "ssh-approval-note")).toContain("sshkeyApprovalSummaryGitSign");
  });

  it("shows the host fingerprint in technical details only when there is one", async () => {
    expect(
      (await create()).querySelector("[data-testid='ssh-approval-technical-details']"),
    ).toBeNull();
    TestBed.resetTestingModule();
    const el = await create({ hostFingerprint: "SHA256:host" });

    expect(el.querySelector("[data-testid='ssh-approval-technical-details']")).not.toBeNull();
    expect(text(el, "ssh-approval-host-fingerprint")).toBe("SHA256:host");
  });

  it("keeps initial focus on Don't allow", async () => {
    const el = await create();

    expect(
      el.querySelector("[data-testid='ssh-approval-deny-button']")?.hasAttribute("cdkFocusInitial"),
    ).toBe(true);
    expect(
      el
        .querySelector("[data-testid='ssh-approval-authorize-button']")
        ?.hasAttribute("cdkFocusInitial"),
    ).toBe(false);
  });

  it("has a title and no warning when the request is local", async () => {
    const el = await create();

    expect(el.querySelector("[bitDialogTitle]")?.textContent).toContain("sshkeyApprovalAllowTitle");
    expect(el.querySelector("[data-testid='ssh-approval-forwarding-warning']")).toBeNull();
  });

  it("shows the forwarding warning with text only for forwarded requests", async () => {
    const el = await create({ isAgentForwarding: true });
    const callout = el.querySelector("[data-testid='ssh-approval-forwarding-warning']");

    expect(callout?.textContent).toContain("sshkeyApprovalForwardingText");
    expect(text(el, "ssh-approval-origin")).toContain("sshkeyApprovalForwardedBadge");
  });

  describe("open", () => {
    it("passes the key and host details to the dialog", () => {
      const dialogService = mock<DialogService>();

      ApproveSshRequestComponent.open(dialogService, "Key", "App", true, "", {
        keyFingerprint: "SHA256:k",
        hostFingerprint: "SHA256:h",
      });

      expect(dialogService.open).toHaveBeenCalledWith(
        ApproveSshRequestComponent,
        expect.objectContaining({
          data: expect.objectContaining({
            keyFingerprint: "SHA256:k",
            hostFingerprint: "SHA256:h",
          }),
        }),
      );
    });

    it.each([
      ["git", "sshkeyApprovalActionGitSign"],
      ["file", "sshkeyApprovalActionSign"],
      ["", "sshkeyApprovalActionLogin"],
    ])("maps the %p namespace to %s", (namespace, key) => {
      const dialogService = mock<DialogService>();

      ApproveSshRequestComponent.open(dialogService, "Key", "App", false, namespace);

      expect(dialogService.open).toHaveBeenCalledWith(
        ApproveSshRequestComponent,
        expect.objectContaining({ data: expect.objectContaining({ action: key }) }),
      );
    });
  });
});

@Pipe({ name: "i18n" })
class FakeI18nPipe implements PipeTransform {
  transform(key: string): string {
    return key;
  }
}
