import { signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { OrganizationUserType, RevocationReasonType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { OrganizationMetadataServiceAbstraction } from "@bitwarden/common/billing/abstractions/organization-metadata.service.abstraction";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Guid, UserId } from "@bitwarden/common/types/guid";
import {
  BitTableV2Component,
  LayoutFooterService,
  TableSelectionModel,
  ToastService,
} from "@bitwarden/components";
import { OrganizationUserId, OrganizationUserStatusType } from "@bitwarden/sdk-internal";
import { BillingConstraintService } from "@bitwarden/web-vault/app/billing/members/billing-constraint/billing-constraint.service";

import { MaxCheckedCount } from "../../../common/people-table-data-source";
import { OrganizationUserView } from "../../core/views/organization-user.view";
import { MemberActionsService } from "../services/member-actions/member-actions.service";
import { BulkActionResult, ConfirmKey } from "../services/member-actions/member-actions.types";
import { MemberDialogManagerService } from "../services/member-dialog-manager/member-dialog-manager.service";

import { MembersBulkActionsBarComponent } from "./members-bulk-actions-bar.component";

const ADMIN_USER_ID = "admin-user-id";

let nextId = 0;
function member(
  status: OrganizationUserStatusType,
  overrides: { type?: OrganizationUserType; userId?: string; claimed?: boolean } = {},
): OrganizationUserView {
  nextId++;
  return new OrganizationUserView({
    id: `member-${nextId}` as Guid,
    userId: (overrides.userId ?? `user-${nextId}`) as UserId,
    email: `member${nextId}@example.com`,
    type: overrides.type ?? OrganizationUserType.User,
    revocationReason: RevocationReasonType.Unknown,
    status,
    permissions: new PermissionsApi(),
    avatarColor: "#175ddc",
    name: `Member ${nextId}`,
    claimedByOrganization: overrides.claimed ?? false,
  });
}

function organization(overrides: Partial<Organization> = {}): Organization {
  return Object.assign(Object.create(Organization.prototype) as Organization, {
    id: "org-id",
    name: "Acme",
    userId: ADMIN_USER_ID,
    type: OrganizationUserType.Owner,
    isProviderUser: false,
    permissions: Object.assign(new PermissionsApi(), { manageUsers: true }),
    useSecretsManager: false,
    usePam: false,
    ...overrides,
  });
}

function result(successfulIds: string[], failed: { id: string; error: string }[] = []) {
  const r = new BulkActionResult();
  r.successful = successfulIds.map((id) => ({ id }));
  r.failed = failed;
  return r;
}

describe("MembersBulkActionsBarComponent", () => {
  let fixture: ComponentFixture<MembersBulkActionsBarComponent>;
  let component: MembersBulkActionsBarComponent;
  let rows: ReturnType<typeof signal<OrganizationUserView[]>>;
  let selectionModel: TableSelectionModel<OrganizationUserView>;
  let memberActionsService: MockProxy<MemberActionsService>;
  let memberDialogManager: MockProxy<MemberDialogManagerService>;
  let billingConstraint: MockProxy<BillingConstraintService>;
  let toastService: MockProxy<ToastService>;
  let pamFlag$: BehaviorSubject<boolean>;
  let completed: jest.Mock;

  async function setup(members: OrganizationUserView[], org = organization()) {
    rows = signal(members);
    selectionModel = new TableSelectionModel<OrganizationUserView>({ multiple: true, rows });

    memberActionsService = mock<MemberActionsService>();
    Object.assign(memberActionsService, { isProcessing: signal(false) });
    memberDialogManager = mock<MemberDialogManagerService>();
    memberDialogManager.openBulkActionFailureDialog.mockResolvedValue(false);
    memberDialogManager.openBulkConfirmFingerprintDialog.mockResolvedValue(true);
    billingConstraint = mock<BillingConstraintService>();
    billingConstraint.seatLimitReached.mockResolvedValue(false);
    toastService = mock<ToastService>();
    pamFlag$ = new BehaviorSubject(false);
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation((flag) =>
      flag === FeatureFlag.Pam ? (pamFlag$ as any) : of(false),
    );
    const organizationMetadataService = mock<OrganizationMetadataServiceAbstraction>();
    organizationMetadataService.getOrganizationMetadata$.mockReturnValue(of({} as any));
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) =>
      args.length ? `${key}(${args.join(",")})` : key,
    );

    await TestBed.configureTestingModule({
      imports: [MembersBulkActionsBarComponent],
      providers: [
        {
          provide: BitTableV2Component,
          useValue: { selectionModel: signal(selectionModel), sorted: rows },
        },
        { provide: MemberActionsService, useValue: memberActionsService },
        { provide: MemberDialogManagerService, useValue: memberDialogManager },
        { provide: BillingConstraintService, useValue: billingConstraint },
        { provide: OrganizationMetadataServiceAbstraction, useValue: organizationMetadataService },
        { provide: ConfigService, useValue: configService },
        { provide: I18nService, useValue: i18nService },
        { provide: ToastService, useValue: toastService },
      ],
    })
      .overrideComponent(MembersBulkActionsBarComponent, {
        set: { imports: [], template: "<ng-template #bar></ng-template>" },
      })
      .compileComponents();

    fixture = TestBed.createComponent(MembersBulkActionsBarComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput("organization", org);
    completed = jest.fn();
    component.actionCompleted.subscribe(completed);
    fixture.detectChanges();
  }

  const available = () => component["available"]().map(({ action }) => action);
  const inline = () => component["inlineActions"]().map((a) => a.action);
  const menu = () => component["menuActions"]().map((a) => a.action);
  const run = async (action: string) => {
    const item = [...component["inlineActions"](), ...component["menuActions"]()].find(
      (a) => a.action === action,
    );
    item!.run();
    await fixture.whenStable();
    // Let the async action chain settle.
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
  };

  describe("layout footer", () => {
    it("renders the bar into the layout footer and detaches it on destroy", async () => {
      await setup([member(OrganizationUserStatusType.Staged)]);
      const layoutFooter = TestBed.inject(LayoutFooterService);

      expect(layoutFooter.portal()).toBeDefined();

      fixture.destroy();

      expect(layoutFooter.portal()).toBeUndefined();
    });
  });

  describe("available actions", () => {
    it("offers nothing when no member is selected", async () => {
      await setup([member(OrganizationUserStatusType.Staged)]);

      expect(available()).toEqual([]);
    });

    it("offers Invite when every selected member is Staged", async () => {
      const members = [
        member(OrganizationUserStatusType.Staged),
        member(OrganizationUserStatusType.Staged),
      ];
      await setup(members);
      selectionModel.select(...members);

      expect(available()).toContain("invite");
      expect(available()).not.toContain("resendInvite");
    });

    it("offers Resend invite when every selected member is Invited", async () => {
      const members = [member(OrganizationUserStatusType.Invited)];
      await setup(members);
      selectionModel.select(...members);

      expect(available()).toContain("resendInvite");
      expect(available()).not.toContain("invite");
    });

    it("offers neither Invite nor Resend invite for a mix of Staged and Invited", async () => {
      const members = [
        member(OrganizationUserStatusType.Staged),
        member(OrganizationUserStatusType.Invited),
      ];
      await setup(members);
      selectionModel.select(...members);

      expect(available()).not.toContain("invite");
      expect(available()).not.toContain("resendInvite");
    });

    it("offers Restore access for Revoked members the admin outranks", async () => {
      const members = [member(OrganizationUserStatusType.Revoked)];
      await setup(members, organization({ type: OrganizationUserType.Admin }));
      selectionModel.select(...members);

      expect(available()).toContain("restore");
    });

    it("hides Restore access when an Admin selects a Revoked Owner", async () => {
      const members = [
        member(OrganizationUserStatusType.Revoked),
        member(OrganizationUserStatusType.Revoked, { type: OrganizationUserType.Owner }),
      ];
      await setup(members, organization({ type: OrganizationUserType.Admin }));
      selectionModel.select(...members);

      expect(available()).not.toContain("restore");
    });

    it("hides Restore access when a Custom user selects a Revoked Admin", async () => {
      const members = [
        member(OrganizationUserStatusType.Revoked, { type: OrganizationUserType.Admin }),
      ];
      await setup(members, organization({ type: OrganizationUserType.Custom }));
      selectionModel.select(...members);

      expect(available()).not.toContain("restore");
    });

    it("leaves the admin out of Revoke rather than letting them block it", async () => {
      const self = member(OrganizationUserStatusType.Confirmed, { userId: ADMIN_USER_ID });
      const other = member(OrganizationUserStatusType.Confirmed);
      await setup([self, other]);
      selectionModel.select(self, other);

      expect(available()).toContain("revoke");
    });

    it("doesn't offer Revoke when the admin is the only selected member", async () => {
      const self = member(OrganizationUserStatusType.Confirmed, { userId: ADMIN_USER_ID });
      await setup([self]);
      selectionModel.select(self);

      expect(available()).not.toContain("revoke");
    });

    it("offers Add to Privileged Controls only with the feature flag on", async () => {
      const members = [member(OrganizationUserStatusType.Confirmed)];
      await setup(members, organization({ usePam: true }));
      selectionModel.select(...members);

      expect(available()).not.toContain("addToPrivilegedControls");

      pamFlag$.next(true);

      expect(available()).toContain("addToPrivilegedControls");
    });

    it("lists the actions in the fixed bar order", async () => {
      const members = [member(OrganizationUserStatusType.Confirmed)];
      await setup(members, organization({ useSecretsManager: true }));
      selectionModel.select(...members);

      expect(available()).toEqual(["revoke", "addToSecretsManager", "remove"]);
    });
  });

  describe("placement", () => {
    it("keeps Revoke inline and moves Remove into the menu for Invited members (Figma)", async () => {
      const members = [
        member(OrganizationUserStatusType.Invited),
        member(OrganizationUserStatusType.Invited),
      ];
      await setup(members, organization({ useSecretsManager: true, usePam: true }));
      pamFlag$.next(true);
      selectionModel.select(...members);

      expect(inline()).toEqual([
        "resendInvite",
        "revoke",
        "addToSecretsManager",
        "addToPrivilegedControls",
      ]);
      expect(menu()).toEqual(["remove"]);
    });

    it("styles destructive menu actions as danger items, the rest as primary", async () => {
      const members = [member(OrganizationUserStatusType.Confirmed, { claimed: true })];
      await setup(members, organization({ useSecretsManager: true }));
      selectionModel.select(...members);

      expect(
        component["menuActions"]().map(({ action, variant }) => ({ action, variant })),
      ).toEqual([{ action: "delete", variant: "danger" }]);
      expect(
        component["inlineActions"]().find((a) => a.action === "addToSecretsManager")?.variant,
      ).toBe("primary");
    });

    it("moves Delete into the menu alongside a non-destructive action", async () => {
      const members = [member(OrganizationUserStatusType.Confirmed, { claimed: true })];
      await setup(members, organization({ useSecretsManager: true }));
      selectionModel.select(...members);

      expect(inline()).toEqual(["revoke", "addToSecretsManager"]);
      expect(menu()).toEqual(["delete"]);
    });

    it("keeps Revoke, Remove and Delete inline when no non-destructive action applies", async () => {
      const members = [member(OrganizationUserStatusType.Confirmed, { claimed: true })];
      await setup(members);
      selectionModel.select(...members);

      expect(inline()).toEqual(["revoke", "delete"]);
      expect(menu()).toEqual([]);
    });
  });

  describe("Invite", () => {
    it("sends with no confirmation, toasts the singular copy, clears the selection and reloads", async () => {
      const staged = member(OrganizationUserStatusType.Staged);
      await setup([staged]);
      selectionModel.select(staged);
      memberActionsService.bulkSendInvite.mockReturnValue(of(result([staged.id])));

      await run("invite");

      expect(memberActionsService.bulkSendInvite).toHaveBeenCalledWith(expect.anything(), [
        staged.id,
      ]);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "inviteSentToast",
      });
      expect(selectionModel.count()).toBe(0);
      expect(completed).toHaveBeenCalled();
    });

    it("sends nothing when the seat limit blocks it", async () => {
      const staged = member(OrganizationUserStatusType.Staged);
      await setup([staged]);
      selectionModel.select(staged);
      billingConstraint.seatLimitReached.mockResolvedValue(true);

      await run("invite");

      expect(memberActionsService.bulkSendInvite).not.toHaveBeenCalled();
      expect(completed).not.toHaveBeenCalled();
    });

    it("acts on the first 500 in table order and unselects the rest", async () => {
      const members = Array.from({ length: MaxCheckedCount + 2 }, () =>
        member(OrganizationUserStatusType.Staged),
      );
      await setup(members);
      // Selected in reverse, so click order differs from table order.
      selectionModel.select(...[...members].reverse());
      let selectedWhileSending = 0;
      memberActionsService.bulkSendInvite.mockImplementation((_org, ids) => {
        selectedWhileSending = selectionModel.count();
        return of(result(ids));
      });

      await run("invite");

      expect(memberActionsService.bulkSendInvite).toHaveBeenCalledWith(
        expect.anything(),
        members.slice(0, MaxCheckedCount).map((m) => m.id),
      );
      expect(selectedWhileSending).toBe(MaxCheckedCount);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: `invitesSentToast(${MaxCheckedCount})`,
      });
    });

    it("opens the failure dialog with the failed members only, and no toast", async () => {
      const sent = member(OrganizationUserStatusType.Staged);
      const failed = member(OrganizationUserStatusType.Staged);
      await setup([sent, failed]);
      selectionModel.select(sent, failed);
      memberActionsService.bulkSendInvite.mockReturnValue(
        of(result([sent.id], [{ id: failed.id, error: "Seat limit" }])),
      );

      await run("invite");

      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        [failed],
        [{ id: failed.id, error: "Seat limit" }],
        "inviteDidNotSendTitle",
        { failed: "inviteDidNotSendCount", succeeded: "inviteSentCount" },
        undefined,
      );
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(selectionModel.count()).toBe(0);
      expect(completed).toHaveBeenCalled();
    });

    it("fails a sent member the server returned no row for as excluded", async () => {
      const sent = member(OrganizationUserStatusType.Staged);
      const missing = member(OrganizationUserStatusType.Staged);
      await setup([sent, missing]);
      selectionModel.select(sent, missing);
      memberActionsService.bulkSendInvite.mockReturnValue(of(result([sent.id])));

      await run("invite");

      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        [missing],
        [{ id: missing.id, error: "bulkFilteredMessage" }],
        "inviteDidNotSendTitle",
        { failed: "inviteDidNotSendCount", succeeded: "inviteSentCount" },
        undefined,
      );
    });
  });

  describe("Resend invite", () => {
    it("sends every selected member without the v1 retry dialog, using Invite's copy", async () => {
      const members = Array.from({ length: MaxCheckedCount + 2 }, () =>
        member(OrganizationUserStatusType.Invited),
      );
      await setup(members);
      selectionModel.select(...members);
      memberActionsService.bulkReinvite.mockReturnValue(of(result(members.map((m) => m.id))));

      await run("resendInvite");

      expect(memberActionsService.bulkReinvite).toHaveBeenCalledWith(expect.anything(), members, {
        offerRetry: false,
      });
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: `invitesSentToast(${members.length})`,
      });
      expect(selectionModel.count()).toBe(0);
    });

    it("doesn't check the seat limit", async () => {
      const invited = member(OrganizationUserStatusType.Invited);
      await setup([invited]);
      selectionModel.select(invited);
      memberActionsService.bulkReinvite.mockReturnValue(of(result([invited.id])));

      await run("resendInvite");

      expect(billingConstraint.seatLimitReached).not.toHaveBeenCalled();
    });

    it("offers to resend to the failed members in the failure dialog", async () => {
      const sent = member(OrganizationUserStatusType.Invited);
      const failed = member(OrganizationUserStatusType.Invited);
      await setup([sent, failed]);
      selectionModel.select(sent, failed);
      memberActionsService.bulkReinvite.mockReturnValue(
        of(result([sent.id], [{ id: failed.id, error: "Mail failed" }])),
      );

      await run("resendInvite");

      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        [failed],
        [{ id: failed.id, error: "Mail failed" }],
        "inviteDidNotSendTitle",
        { failed: "inviteDidNotSendCount", succeeded: "inviteSentCount" },
        "bulkResendInvitations",
      );
      expect(memberActionsService.bulkReinvite).toHaveBeenCalledTimes(1);
      expect(selectionModel.count()).toBe(0);
      expect(completed).toHaveBeenCalledTimes(1);
    });

    it("resends to only the failed members when the admin tries again, and toasts that outcome", async () => {
      const sent = member(OrganizationUserStatusType.Invited);
      const failed = member(OrganizationUserStatusType.Invited);
      await setup([sent, failed]);
      selectionModel.select(sent, failed);
      memberActionsService.bulkReinvite
        .mockReturnValueOnce(of(result([sent.id], [{ id: failed.id, error: "Mail failed" }])))
        .mockReturnValueOnce(of(result([failed.id])));
      memberDialogManager.openBulkActionFailureDialog.mockResolvedValueOnce(true);

      await run("resendInvite");

      expect(memberActionsService.bulkReinvite).toHaveBeenNthCalledWith(
        2,
        expect.anything(),
        [failed],
        { offerRetry: false },
      );
      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledTimes(1);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "inviteSentToast",
      });
      expect(selectionModel.count()).toBe(0);
      expect(completed).toHaveBeenCalledTimes(1);
    });

    it("lists the members that fail again, offering another retry", async () => {
      const failed = member(OrganizationUserStatusType.Invited);
      await setup([failed]);
      selectionModel.select(failed);
      memberActionsService.bulkReinvite
        .mockReturnValueOnce(of(result([], [{ id: failed.id, error: "Mail failed" }])))
        .mockReturnValueOnce(of(result([], [{ id: failed.id, error: "Still failing" }])));
      memberDialogManager.openBulkActionFailureDialog.mockResolvedValueOnce(true);

      await run("resendInvite");

      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenLastCalledWith(
        [failed],
        [{ id: failed.id, error: "Still failing" }],
        "inviteDidNotSendTitle",
        { failed: "inviteDidNotSendCount", succeeded: "invitesSentCount(0)" },
        "bulkResendInvitations",
      );
      expect(memberActionsService.bulkReinvite).toHaveBeenCalledTimes(2);
      expect(toastService.showToast).not.toHaveBeenCalled();
    });
  });

  describe("Restore access", () => {
    it("restores after the seat limit check and toasts the plural copy", async () => {
      const members = [
        member(OrganizationUserStatusType.Revoked),
        member(OrganizationUserStatusType.Revoked),
      ];
      await setup(members);
      selectionModel.select(...members);
      memberActionsService.bulkRestore.mockReturnValue(of(result(members.map((m) => m.id))));

      await run("restore");

      expect(billingConstraint.seatLimitReached).toHaveBeenCalledWith(
        undefined,
        expect.anything(),
        "restore",
      );
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "membersRestoredToast(2)",
      });
    });

    it("lists every member with the message when the request is rejected as a whole", async () => {
      const members = [
        member(OrganizationUserStatusType.Revoked),
        member(OrganizationUserStatusType.Revoked),
      ];
      await setup(members);
      selectionModel.select(...members);
      const failed = members.map((m) => ({ id: m.id, error: "Seat limit reached" }));
      memberActionsService.bulkRestore.mockReturnValue(of(result([], failed)));

      await run("restore");

      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        members,
        failed,
        "membersAccessNotRestoredTitle(2)",
        { failed: "membersNotRestoredCount(2)", succeeded: "membersRestoredCount(0)" },
        undefined,
      );
    });
  });
  describe("Confirm", () => {
    const confirmKey = (m: OrganizationUserView): ConfirmKey => ({
      id: m.id,
      fingerprint: `phrase-of-${m.id}`,
      memberFingerprint: {
        organizationUserId: m.id as unknown as OrganizationUserId,
        fingerprint: {
          entityId: m.userId,
          entityType: "user",
          fingerprintText: `phrase-of-${m.id}`,
        },
      },
    });
    const noKey = (m: OrganizationUserView) => ({ id: m.id, error: "noPublicKeyAvailable" });

    it("is offered when every selected member is Accepted", async () => {
      const members = [
        member(OrganizationUserStatusType.Accepted),
        member(OrganizationUserStatusType.Accepted),
      ];
      await setup(members);
      selectionModel.select(...members);

      expect(available()).toContain("confirm");
    });

    it("isn't offered when a selected member doesn't need confirming", async () => {
      const members = [
        member(OrganizationUserStatusType.Accepted),
        member(OrganizationUserStatusType.Confirmed),
      ];
      await setup(members);
      selectionModel.select(...members);

      expect(available()).not.toContain("confirm");
    });

    it("shows each fingerprint, then confirms with the same keys and toasts", async () => {
      const members = [
        member(OrganizationUserStatusType.Accepted),
        member(OrganizationUserStatusType.Accepted),
      ];
      await setup(members);
      selectionModel.select(...[...members].reverse());
      const withKey = members.map(confirmKey);
      memberActionsService.getConfirmKeys.mockReturnValue(of({ withKey, withoutKey: [] }));
      memberActionsService.bulkConfirm.mockReturnValue(of(result(members.map((m) => m.id))));

      await run("confirm");

      expect(memberActionsService.getConfirmKeys).toHaveBeenCalledTimes(1);
      expect(memberActionsService.getConfirmKeys).toHaveBeenCalledWith(expect.anything(), members);
      expect(memberDialogManager.openBulkConfirmFingerprintDialog).toHaveBeenCalledWith(
        members.map((m) => ({ member: m, fingerprint: `phrase-of-${m.id}` })),
      );
      expect(memberActionsService.bulkConfirm).toHaveBeenCalledWith(expect.anything(), withKey);
      expect(memberActionsService.bulkConfirm.mock.calls[0][1]).toBe(withKey);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "membersConfirmedToast(2)",
      });
      expect(selectionModel.count()).toBe(0);
      expect(completed).toHaveBeenCalled();
    });

    it("toasts the singular copy for one member", async () => {
      const accepted = member(OrganizationUserStatusType.Accepted);
      await setup([accepted]);
      selectionModel.select(accepted);
      memberActionsService.getConfirmKeys.mockReturnValue(
        of({ withKey: [confirmKey(accepted)], withoutKey: [] }),
      );
      memberActionsService.bulkConfirm.mockReturnValue(of(result([accepted.id])));

      await run("confirm");

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "memberConfirmedToast",
      });
    });

    it("sends nothing, reports nothing and keeps the selection on Cancel", async () => {
      const accepted = member(OrganizationUserStatusType.Accepted);
      await setup([accepted]);
      selectionModel.select(accepted);
      memberActionsService.getConfirmKeys.mockReturnValue(
        of({ withKey: [confirmKey(accepted)], withoutKey: [] }),
      );
      memberDialogManager.openBulkConfirmFingerprintDialog.mockResolvedValue(false);

      await run("confirm");

      expect(memberActionsService.bulkConfirm).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(memberDialogManager.openBulkActionFailureDialog).not.toHaveBeenCalled();
      expect(selectionModel.count()).toBe(1);
      expect(completed).not.toHaveBeenCalled();
    });

    it("leaves members without a key out of the dialog and adds them to the failures", async () => {
      const keyed = member(OrganizationUserStatusType.Accepted);
      const keyless = member(OrganizationUserStatusType.Accepted);
      await setup([keyed, keyless]);
      selectionModel.select(keyed, keyless);
      memberActionsService.getConfirmKeys.mockReturnValue(
        of({ withKey: [confirmKey(keyed)], withoutKey: [noKey(keyless)] }),
      );
      memberActionsService.bulkConfirm.mockReturnValue(of(result([keyed.id])));

      await run("confirm");

      expect(memberDialogManager.openBulkConfirmFingerprintDialog).toHaveBeenCalledWith([
        { member: keyed, fingerprint: `phrase-of-${keyed.id}` },
      ]);
      expect(memberActionsService.bulkConfirm).toHaveBeenCalledWith(expect.anything(), [
        confirmKey(keyed),
      ]);
      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        [keyless],
        [noKey(keyless)],
        "memberNotConfirmedTitle",
        { failed: "memberNotConfirmedCount", succeeded: "memberConfirmedCount" },
        undefined,
      );
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("skips the fingerprint dialog and sends nothing when no member has a key", async () => {
      const members = [
        member(OrganizationUserStatusType.Accepted),
        member(OrganizationUserStatusType.Accepted),
      ];
      await setup(members);
      selectionModel.select(...members);
      memberActionsService.getConfirmKeys.mockReturnValue(
        of({ withKey: [], withoutKey: members.map(noKey) }),
      );

      await run("confirm");

      expect(memberDialogManager.openBulkConfirmFingerprintDialog).not.toHaveBeenCalled();
      expect(memberActionsService.bulkConfirm).not.toHaveBeenCalled();
      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        members,
        members.map(noKey),
        "membersNotConfirmedTitle(2)",
        { failed: "membersNotConfirmedCount(2)", succeeded: "membersConfirmedCount(0)" },
        undefined,
      );
    });

    it("reports every member when the confirm fails as a whole", async () => {
      const members = [
        member(OrganizationUserStatusType.Accepted),
        member(OrganizationUserStatusType.Accepted),
      ];
      await setup(members);
      selectionModel.select(...members);
      memberActionsService.getConfirmKeys.mockReturnValue(
        of({ withKey: members.map(confirmKey), withoutKey: [] }),
      );
      const failed = members.map((m) => ({ id: m.id, error: "unexpectedError" }));
      memberActionsService.bulkConfirm.mockReturnValue(of(result([], failed)));

      await run("confirm");

      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        members,
        failed,
        "membersNotConfirmedTitle(2)",
        { failed: "membersNotConfirmedCount(2)", succeeded: "membersConfirmedCount(0)" },
        undefined,
      );
    });

    it("acts on the first 500 in table order and unselects the rest", async () => {
      const members = Array.from({ length: MaxCheckedCount + 2 }, () =>
        member(OrganizationUserStatusType.Accepted),
      );
      await setup(members);
      selectionModel.select(...members);
      memberActionsService.getConfirmKeys.mockReturnValue(of({ withKey: [], withoutKey: [] }));

      await run("confirm");

      expect(memberActionsService.getConfirmKeys).toHaveBeenCalledWith(
        expect.anything(),
        members.slice(0, MaxCheckedCount),
      );
    });
  });
  describe.each([
    {
      label: "Add to Secrets Manager",
      action: "addToSecretsManager",
      product: "secretsManager",
      org: { useSecretsManager: true },
      access: "accessSecretsManager",
      request: "bulkEnableSecretsManager",
      other: "bulkEnablePam",
      pamFlag: false,
    },
    {
      label: "Add to Privileged Controls",
      action: "addToPrivilegedControls",
      product: "privilegedControls",
      org: { usePam: true },
      access: "accessPam",
      request: "bulkEnablePam",
      other: "bulkEnableSecretsManager",
      pamFlag: true,
    },
  ] as const)("$label", ({ action, product, org, access, request, other, pamFlag }) => {
    async function setupFor(members: OrganizationUserView[]) {
      await setup(members, organization(org));
      pamFlag$.next(pamFlag);
      memberDialogManager.openBulkAddToProductDialog.mockResolvedValue(true);
    }

    const withAccess = (m: OrganizationUserView) => Object.assign(m, { [access]: true });

    it("is offered when no selected member has access", async () => {
      const members = [
        member(OrganizationUserStatusType.Confirmed),
        member(OrganizationUserStatusType.Invited),
      ];
      await setupFor(members);
      selectionModel.select(...members);

      expect(available()).toContain(action);
    });

    it("isn't offered when a selected member already has access", async () => {
      const members = [
        member(OrganizationUserStatusType.Confirmed),
        withAccess(member(OrganizationUserStatusType.Confirmed)),
      ];
      await setupFor(members);
      selectionModel.select(...members);

      expect(available()).not.toContain(action);
    });

    it("isn't offered when a selected member is Revoked", async () => {
      const members = [
        member(OrganizationUserStatusType.Confirmed),
        member(OrganizationUserStatusType.Revoked),
      ];
      await setupFor(members);
      selectionModel.select(...members);

      expect(available()).not.toContain(action);
    });

    it("lists the members in table order, then adds them and toasts the plural copy", async () => {
      const members = [
        member(OrganizationUserStatusType.Confirmed),
        member(OrganizationUserStatusType.Confirmed),
      ];
      await setupFor(members);
      selectionModel.select(...[...members].reverse());
      memberActionsService[request].mockReturnValue(of(result(members.map((m) => m.id))));

      await run(action);

      expect(memberDialogManager.openBulkAddToProductDialog).toHaveBeenCalledWith({
        product,
        members,
      });
      expect(memberActionsService[request]).toHaveBeenCalledWith(
        expect.anything(),
        members.map((m) => m.id),
      );
      expect(memberActionsService[other]).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: `membersAddedToProductToast(2,${product})`,
      });
      expect(selectionModel.count()).toBe(0);
      expect(completed).toHaveBeenCalled();
    });

    it("toasts the singular copy for one member", async () => {
      const confirmed = member(OrganizationUserStatusType.Confirmed);
      await setupFor([confirmed]);
      selectionModel.select(confirmed);
      memberActionsService[request].mockReturnValue(of(result([confirmed.id])));

      await run(action);

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: `memberAddedToProductToast(${product})`,
      });
    });

    it("sends nothing, reports nothing and keeps the selection on Cancel", async () => {
      const confirmed = member(OrganizationUserStatusType.Confirmed);
      await setupFor([confirmed]);
      selectionModel.select(confirmed);
      memberDialogManager.openBulkAddToProductDialog.mockResolvedValue(false);

      await run(action);

      expect(memberActionsService[request]).not.toHaveBeenCalled();
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(memberDialogManager.openBulkActionFailureDialog).not.toHaveBeenCalled();
      expect(selectionModel.count()).toBe(1);
      expect(completed).not.toHaveBeenCalled();
    });

    it("lists only the failed members, and a member with no row as excluded", async () => {
      const [added, failed, unreported] = [
        member(OrganizationUserStatusType.Confirmed),
        member(OrganizationUserStatusType.Confirmed),
        member(OrganizationUserStatusType.Confirmed),
      ];
      await setupFor([added, failed, unreported]);
      selectionModel.select(added, failed, unreported);
      memberActionsService[request].mockReturnValue(
        of(result([added.id], [{ id: failed.id, error: "Member already has access." }])),
      );

      await run(action);

      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        [failed, unreported],
        [
          { id: failed.id, error: "Member already has access." },
          { id: unreported.id, error: "bulkFilteredMessage" },
        ],
        `membersNotAddedToProductTitle(2,${product})`,
        { failed: "membersNotAddedCount(2)", succeeded: "memberAddedCount" },
        undefined,
      );
      expect(toastService.showToast).not.toHaveBeenCalled();
    });

    it("lists every member with the message when the request is rejected as a whole", async () => {
      const members = [
        member(OrganizationUserStatusType.Confirmed),
        member(OrganizationUserStatusType.Confirmed),
      ];
      await setupFor(members);
      selectionModel.select(...members);
      const failed = members.map((m) => ({ id: m.id, error: "Seat limit has been reached." }));
      memberActionsService[request].mockReturnValue(of(result([], failed)));

      await run(action);

      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        members,
        failed,
        `membersNotAddedToProductTitle(2,${product})`,
        { failed: "membersNotAddedCount(2)", succeeded: "membersAddedCount(0)" },
        undefined,
      );
    });

    it("acts on the first 500 in table order and unselects the rest", async () => {
      const members = Array.from({ length: MaxCheckedCount + 2 }, () =>
        member(OrganizationUserStatusType.Confirmed),
      );
      await setupFor(members);
      selectionModel.select(...members);
      memberDialogManager.openBulkAddToProductDialog.mockResolvedValue(false);

      await run(action);

      expect(memberDialogManager.openBulkAddToProductDialog).toHaveBeenCalledWith({
        product,
        members: members.slice(0, MaxCheckedCount),
      });
      expect(selectionModel.count()).toBe(MaxCheckedCount);
    });
  });

  describe.each([
    {
      action: "revoke",
      method: "bulkRevoke",
      status: OrganizationUserStatusType.Confirmed,
      claimed: false,
      toast: "membersRevokedToast(2)",
      singularToast: "memberRevokedToast",
      failureTitle: "memberNotRevokedTitle",
      failureSummary: { failed: "memberNotRevokedTitle", succeeded: "memberRevokedToast" },
    },
    {
      action: "remove",
      method: "bulkRemove",
      status: OrganizationUserStatusType.Confirmed,
      claimed: false,
      toast: "membersRemovedFromOrgToast(2)",
      singularToast: "memberRemovedFromOrgToast",
      failureTitle: "memberNotRemovedTitle",
      failureSummary: { failed: "memberNotRemovedTitle", succeeded: "memberRemovedFromOrgToast" },
    },
    {
      action: "delete",
      method: "bulkDelete",
      status: OrganizationUserStatusType.Confirmed,
      claimed: true,
      toast: "memberAccountsDeletedToast(2)",
      singularToast: "memberAccountDeletedToast",
      failureTitle: "memberNotDeletedTitle",
      failureSummary: { failed: "memberNotDeletedTitle", succeeded: "memberAccountDeletedToast" },
    },
  ] as const)("$action", (c) => {
    const target = () => member(c.status, { claimed: c.claimed });

    it("confirms, sends, toasts, clears the selection and reloads", async () => {
      const members = [target(), target()];
      await setup(members);
      selectionModel.select(...members);
      memberDialogManager.openMemberActionConfirm.mockResolvedValue(true);
      memberActionsService[c.method].mockReturnValue(of(result(members.map((m) => m.id))));

      await run(c.action);

      expect(memberDialogManager.openMemberActionConfirm).toHaveBeenCalledWith({
        action: c.action,
        members,
        selfExcluded: false,
        organizationName: "Acme",
      });
      expect(memberActionsService[c.method]).toHaveBeenCalledWith(expect.anything(), members);
      expect(toastService.showToast).toHaveBeenCalledWith({ variant: "success", message: c.toast });
      expect(selectionModel.count()).toBe(0);
      expect(completed).toHaveBeenCalled();
    });

    it("sends nothing and keeps the selection when the admin cancels", async () => {
      const members = [target(), target()];
      await setup(members);
      selectionModel.select(...members);
      memberDialogManager.openMemberActionConfirm.mockResolvedValue(false);

      await run(c.action);

      expect(memberActionsService[c.method]).not.toHaveBeenCalled();
      expect(selectionModel.count()).toBe(2);
      expect(completed).not.toHaveBeenCalled();
    });

    it("leaves the admin out of the dialog's count and the request", async () => {
      const self = member(c.status, { userId: ADMIN_USER_ID, claimed: c.claimed });
      const other = target();
      await setup([self, other]);
      selectionModel.select(self, other);
      memberDialogManager.openMemberActionConfirm.mockResolvedValue(true);
      memberActionsService[c.method].mockReturnValue(of(result([other.id])));

      await run(c.action);

      expect(memberDialogManager.openMemberActionConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ members: [other], selfExcluded: true }),
      );
      expect(memberActionsService[c.method]).toHaveBeenCalledWith(expect.anything(), [other]);
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: c.singularToast,
      });
    });

    it("opens the failure dialog with the server's reasons, and no toast", async () => {
      const done = target();
      const failed = target();
      await setup([done, failed]);
      selectionModel.select(done, failed);
      memberDialogManager.openMemberActionConfirm.mockResolvedValue(true);
      memberActionsService[c.method].mockReturnValue(
        of(result([done.id], [{ id: failed.id, error: "Server reason" }])),
      );

      await run(c.action);

      expect(memberDialogManager.openBulkActionFailureDialog).toHaveBeenCalledWith(
        [failed],
        [{ id: failed.id, error: "Server reason" }],
        c.failureTitle,
        c.failureSummary,
        undefined,
      );
      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(selectionModel.count()).toBe(0);
    });

    it("acts on the first 500 in table order, unselecting the rest only once confirmed", async () => {
      const members = Array.from({ length: MaxCheckedCount + 2 }, target);
      await setup(members);
      selectionModel.select(...[...members].reverse());
      let selectedWhileConfirming = 0;
      let selectedWhileSending = 0;
      memberDialogManager.openMemberActionConfirm.mockImplementation(async () => {
        selectedWhileConfirming = selectionModel.count();
        return true;
      });
      memberActionsService[c.method].mockImplementation((_org, sent) => {
        selectedWhileSending = selectionModel.count();
        return of(result(sent.map((m) => m.id)));
      });

      await run(c.action);

      const first500 = members.slice(0, MaxCheckedCount);
      expect(memberDialogManager.openMemberActionConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ members: first500, selfExcluded: false }),
      );
      expect(memberActionsService[c.method]).toHaveBeenCalledWith(expect.anything(), first500);
      expect(selectedWhileConfirming).toBe(MaxCheckedCount + 2);
      expect(selectedWhileSending).toBe(MaxCheckedCount);
    });
  });
});
