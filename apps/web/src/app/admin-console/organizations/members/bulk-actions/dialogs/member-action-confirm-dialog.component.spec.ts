import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { mock } from "jest-mock-extended";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { OrganizationUserType, RevocationReasonType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Guid, UserId } from "@bitwarden/common/types/guid";
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";
import { OrganizationUserStatusType } from "@bitwarden/sdk-internal";

import { OrganizationUserView } from "../../../core/views/organization-user.view";

import {
  MemberActionConfirmDialogComponent,
  MemberActionConfirmParams,
  MemberConfirmAction,
} from "./member-action-confirm-dialog.component";

let nextId = 0;
function member(
  status: OrganizationUserStatusType,
  hasMasterPassword = true,
): OrganizationUserView {
  nextId++;
  const view = new OrganizationUserView({
    id: `member-${nextId}` as Guid,
    userId: `user-${nextId}` as UserId,
    email: `member${nextId}@example.com`,
    type: OrganizationUserType.User,
    revocationReason: RevocationReasonType.Unknown,
    status,
    permissions: new PermissionsApi(),
    avatarColor: "#175ddc",
    name: `Member ${nextId}`,
    claimedByOrganization: false,
  });
  view.hasMasterPassword = hasMasterPassword;
  return view;
}

describe("MemberActionConfirmDialogComponent", () => {
  let fixture: ComponentFixture<MemberActionConfirmDialogComponent>;
  let component: MemberActionConfirmDialogComponent;
  let dialogRef: { close: jest.Mock };

  async function setup(params: Partial<MemberActionConfirmParams>) {
    dialogRef = { close: jest.fn() };
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) =>
      args.length ? `${key}(${args.join(",")})` : key,
    );

    await TestBed.configureTestingModule({
      imports: [MemberActionConfirmDialogComponent],
      providers: [
        {
          provide: DIALOG_DATA,
          useValue: {
            action: MemberConfirmAction.Remove,
            members: [],
            selfExcluded: false,
            organizationName: "Acme",
            ...params,
          },
        },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
        { provide: UserNamePipe, useValue: mock<UserNamePipe>() },
        provideNoopAnimations(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MemberActionConfirmDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  it("shows the simple layout with the plural copy when nothing needs listing", async () => {
    await setup({
      action: MemberConfirmAction.Revoke,
      members: [
        member(OrganizationUserStatusType.Confirmed),
        member(OrganizationUserStatusType.Invited),
      ],
    });

    expect(component["layout"]()).toBe("simple");
    expect(component["title"]()).toBe("revokeAccessForMembersTitle(2)");
    expect(component["body"]()).toBe("revokeMembersConfirmBody(Acme)");
    expect(query("bit-simple-dialog")).not.toBeNull();
    expect(query("[data-testid=member-action-confirm-self-excluded]")).toBeNull();
  });

  it("names the organization in the singular Remove body", async () => {
    await setup({
      action: MemberConfirmAction.Remove,
      members: [member(OrganizationUserStatusType.Confirmed)],
    });

    expect(component["title"]()).toBe("removeMemberCountTitle");
    expect(component["body"]()).toBe("removeMemberConfirmBody(Acme)");
  });

  it("uses the singular copy for one member", async () => {
    await setup({
      action: MemberConfirmAction.Delete,
      members: [member(OrganizationUserStatusType.Confirmed)],
    });

    expect(component["title"]()).toBe("deleteMemberAccountCountTitle");
    expect(component["body"]()).toBe("deleteMemberAccountConfirmBody");
  });

  it("passes the count to the plural delete body", async () => {
    await setup({
      action: MemberConfirmAction.Delete,
      members: [
        member(OrganizationUserStatusType.Confirmed),
        member(OrganizationUserStatusType.Revoked),
      ],
    });

    expect(component["title"]()).toBe("deleteMemberAccountsCountTitle(2)");
    expect(component["body"]()).toBe("deleteMemberAccountsConfirmBody(2)");
  });

  it("shows the own-account note when the admin was left out", async () => {
    await setup({
      action: MemberConfirmAction.Remove,
      members: [member(OrganizationUserStatusType.Confirmed)],
      selfExcluded: true,
    });

    expect(query("[data-testid=member-action-confirm-self-excluded]")?.textContent).toContain(
      "excludedCantRemoveSelf",
    );
  });

  it.each([MemberConfirmAction.Revoke, MemberConfirmAction.Remove])(
    "lists Needs confirmation and Active members without a master password for %s",
    async (action) => {
      const accepted = member(OrganizationUserStatusType.Accepted, false);
      const confirmed = member(OrganizationUserStatusType.Confirmed, false);
      const invited = member(OrganizationUserStatusType.Invited, false);
      const withPassword = member(OrganizationUserStatusType.Confirmed, true);
      await setup({ action, members: [accepted, confirmed, invited, withPassword] });

      expect(component["layout"]()).toBe("full");
      expect(component["withoutMasterPassword"]()).toEqual([accepted, confirmed]);
      expect(component["noMasterPasswordWarning"]()).toBe(
        `${action}MembersNoMasterPasswordWarning(2)`,
      );
      expect(query("bit-dialog")).not.toBeNull();
      expect(
        query("[data-testid=member-action-confirm-no-master-password-warning]")?.textContent,
      ).toContain(`${action}MembersNoMasterPasswordWarning(2)`);
    },
  );

  it("uses the singular warning for one member without a master password", async () => {
    await setup({
      action: MemberConfirmAction.Revoke,
      members: [
        member(OrganizationUserStatusType.Confirmed, false),
        member(OrganizationUserStatusType.Confirmed, true),
      ],
    });

    expect(component["noMasterPasswordWarning"]()).toBe("revokeMemberNoMasterPasswordWarning");
  });

  it("never lists members without a master password for Delete", async () => {
    await setup({
      action: MemberConfirmAction.Delete,
      members: [member(OrganizationUserStatusType.Confirmed, false)],
    });

    expect(component["layout"]()).toBe("simple");
    expect(component["withoutMasterPassword"]()).toEqual([]);
  });

  describe("single member, from a row menu", () => {
    it.each([
      [MemberConfirmAction.Revoke, "revokeThisMembersAccessTitle", "revokeMemberConfirmBody(Acme)"],
      [MemberConfirmAction.Remove, "removeMember", "removeMemberConfirmBody(Acme)"],
      [MemberConfirmAction.Delete, "deleteMemberAccountTitle", "deleteMemberAccountConfirmBody"],
    ] as const)("uses the single-member copy for %s", async (action, title, body) => {
      await setup({
        action,
        members: [member(OrganizationUserStatusType.Confirmed)],
        single: true,
      });

      expect(component["layout"]()).toBe("simple");
      expect(component["title"]()).toBe(title);
      expect(component["body"]()).toBe(body);
      expect(query("[data-testid=member-action-confirm-no-master-password-warning]")).toBeNull();
    });

    it.each([
      [MemberConfirmAction.Revoke, "revokeThisMemberNoMasterPasswordWarning"],
      [MemberConfirmAction.Remove, "removeThisMemberNoMasterPasswordWarning"],
    ] as const)(
      "shows a default-size dialog with the warning inline for %s without a master password",
      async (action, warning) => {
        await setup({
          action,
          members: [member(OrganizationUserStatusType.Confirmed, false)],
          single: true,
        });

        expect(component["layout"]()).toBe("default");
        expect(query("bit-simple-dialog")).toBeNull();
        expect(query("bit-dialog")).not.toBeNull();
        expect(query("bit-table-v2")).toBeNull();
        expect(
          query("[data-testid=member-action-confirm-no-master-password-warning]")?.textContent,
        ).toContain(warning);
      },
    );

    it("warns that removing a Key Connector member permanently deactivates their account", async () => {
      const keyConnectorMember = member(OrganizationUserStatusType.Confirmed);
      keyConnectorMember.usesKeyConnector = true;

      await setup({
        action: MemberConfirmAction.Remove,
        members: [keyConnectorMember],
        single: true,
      });

      expect(component["body"]()).toBe("removeUserConfirmationKeyConnector");
    });

    it.each([MemberConfirmAction.Revoke, MemberConfirmAction.Delete])(
      "keeps the usual body for %s of a Key Connector member",
      async (action) => {
        const keyConnectorMember = member(OrganizationUserStatusType.Confirmed);
        keyConnectorMember.usesKeyConnector = true;

        await setup({ action, members: [keyConnectorMember], single: true });

        expect(component["body"]()).not.toBe("removeUserConfirmationKeyConnector");
      },
    );

    it("has no warning for Delete without a master password", async () => {
      await setup({
        action: MemberConfirmAction.Delete,
        members: [member(OrganizationUserStatusType.Confirmed, false)],
        single: true,
      });

      expect(component["noMasterPasswordWarning"]()).toBeUndefined();
    });
  });

  it("closes with true on confirm and false on cancel", async () => {
    await setup({
      action: MemberConfirmAction.Remove,
      members: [member(OrganizationUserStatusType.Confirmed)],
    });

    query("#member-action-confirm-dialog_button_confirm")!.click();
    query("#member-action-confirm-dialog_button_cancel")!.click();

    expect(dialogRef.close.mock.calls).toEqual([[true], [false]]);
  });
});
