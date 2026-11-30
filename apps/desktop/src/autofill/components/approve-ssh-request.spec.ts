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
            action: "sshActionSign",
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

  it("labels the app, key and action", async () => {
    const el = await create();
    const rows = el.querySelector("[data-testid='ssh-approval-details']")?.textContent ?? "";

    expect(rows).toContain("sshkeyApprovalAppLabel");
    expect(rows).toContain("ssh-keygen");
    expect(rows).toContain("sshkeyApprovalKeyLabel");
    expect(rows).toContain("Example deploy key");
    expect(rows).toContain("sshkeyApprovalActionLabel");
    expect(rows).toContain("sshActionSign");
  });

  it("has a title and no warning when the request is local", async () => {
    const el = await create();

    expect(el.querySelector("[bitDialogTitle]")?.textContent).toContain("sshkeyApprovalTitle");
    expect(el.querySelector("[data-testid='ssh-approval-forwarding-warning']")).toBeNull();
  });

  it("shows the forwarding warning with text only for forwarded requests", async () => {
    const el = await create({ isAgentForwarding: true });
    const callout = el.querySelector("[data-testid='ssh-approval-forwarding-warning']");

    expect(callout?.textContent).toContain("sshkeyApprovalForwardingText");
  });

  describe("open", () => {
    it.each([
      ["git", "sshActionGitSign"],
      ["file", "sshActionSign"],
      ["", "sshActionLogin"],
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
