import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import {
  OrganizationUserStatusType,
  OrganizationUserType,
} from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { OrganizationBillingMetadataResponse } from "@bitwarden/common/billing/models/response/organization-billing-metadata.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogService, ToastService } from "@bitwarden/components";

import { EntityEventsComponent } from "../../../../../dirt/event-logs";
import { OrganizationUserView } from "../../../core/views/organization-user.view";
import { BulkAddToProductDialogComponent } from "../../bulk-actions/dialogs/bulk-add-to-product-dialog.component";
import { MemberActionConfirmDialogComponent } from "../../bulk-actions/dialogs/member-action-confirm-dialog.component";
import { AccountRecoveryDialogComponent } from "../../components/account-recovery/account-recovery-dialog.component";
import { BulkConfirmDialogComponent } from "../../components/bulk/bulk-confirm-dialog.component";
import { BulkConfirmFingerprintDialogComponent } from "../../components/bulk/bulk-confirm-fingerprint-dialog.component";
import { BulkDeleteDialogComponent } from "../../components/bulk/bulk-delete-dialog.component";
import { BulkEnablePrivilegedControlsDialogComponent } from "../../components/bulk/bulk-enable-privileged-controls-dialog.component";
import { BulkEnableSecretsManagerDialogComponent } from "../../components/bulk/bulk-enable-sm-dialog.component";
import { BulkRemoveDialogComponent } from "../../components/bulk/bulk-remove-dialog.component";
import { BulkRestoreRevokeComponent } from "../../components/bulk/bulk-restore-revoke.component";
import { BulkStatusComponent } from "../../components/bulk/bulk-status.component";
import { EditMemberDialogComponent } from "../../components/edit-member-dialog";
import { InviteMembersDialogComponent } from "../../components/invite-members-dialog";
import { MemberDialogResult, MemberDialogTab } from "../../components/member-dialog";
import { DeleteManagedMemberWarningService } from "../delete-managed-member/delete-managed-member-warning.service";

import { MemberDialogManagerService } from "./member-dialog-manager.service";

describe("MemberDialogManagerService", () => {
  let service: MemberDialogManagerService;
  let dialogService: MockProxy<DialogService>;
  let i18nService: MockProxy<I18nService>;
  let toastService: MockProxy<ToastService>;
  let userNamePipe: MockProxy<UserNamePipe>;
  let deleteManagedMemberWarningService: MockProxy<DeleteManagedMemberWarningService>;

  let mockOrganization: Organization;
  let mockUser: OrganizationUserView;
  let mockBillingMetadata: OrganizationBillingMetadataResponse;

  beforeEach(() => {
    dialogService = mock<DialogService>();
    i18nService = mock<I18nService>();
    toastService = mock<ToastService>();
    userNamePipe = mock<UserNamePipe>();
    deleteManagedMemberWarningService = mock<DeleteManagedMemberWarningService>();

    TestBed.configureTestingModule({
      providers: [
        MemberDialogManagerService,
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: ToastService, useValue: toastService },
        { provide: UserNamePipe, useValue: userNamePipe },
        {
          provide: DeleteManagedMemberWarningService,
          useValue: deleteManagedMemberWarningService,
        },
      ],
    });

    service = TestBed.inject(MemberDialogManagerService);

    // Setup mock data
    mockOrganization = {
      id: "org-id",
      canManageUsers: true,
      useOrganizationDomains: true,
    } as Organization;

    mockUser = {
      id: "user-id",
      email: "test@example.com",
      name: "Test User",
      type: OrganizationUserType.User,
      usesKeyConnector: false,
      status: OrganizationUserStatusType.Confirmed,
      hasMasterPassword: true,
      accessSecretsManager: false,
      claimedByOrganization: false,
      twoFactorEnabled: false,
    } as OrganizationUserView;

    mockBillingMetadata = {
      organizationOccupiedSeats: 10,
      isOnSecretsManagerStandalone: false,
    } as OrganizationBillingMetadataResponse;

    userNamePipe.transform.mockReturnValue("Test User");
  });

  describe("openInviteDialog", () => {
    it("should open the invite dialog with correct parameters", async () => {
      const mockDialogRef = { closed: of(MemberDialogResult.Saved) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const allUsers = [
        { email: "user1@example.com" } as OrganizationUserView,
        { email: "user2@example.com" } as OrganizationUserView,
      ];

      const result = await service.openInviteDialog(
        mockOrganization,
        mockBillingMetadata,
        allUsers,
      );

      expect(dialogService.open).toHaveBeenCalledWith(
        InviteMembersDialogComponent,
        expect.objectContaining({
          data: {
            organizationId: mockOrganization.id,
            allOrganizationUsers: allUsers,
            occupiedSeatCount: 10,
            isOnSecretsManagerStandalone: false,
            subscriptionChangesBlocked: false,
            showCoachMarks: false,
          },
        }),
      );
      expect(result).toBe(MemberDialogResult.Saved);
    });

    it("should return Canceled when dialog is closed without result", async () => {
      const mockDialogRef = { closed: of(null) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const result = await service.openInviteDialog(mockOrganization, mockBillingMetadata, []);

      expect(result).toBe(MemberDialogResult.Canceled);
    });

    it("should handle null billing metadata", async () => {
      const mockDialogRef = { closed: of(MemberDialogResult.Saved) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      await service.openInviteDialog(mockOrganization, null, []);

      expect(dialogService.open).toHaveBeenCalledWith(
        InviteMembersDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({
            occupiedSeatCount: 0,
            isOnSecretsManagerStandalone: false,
            subscriptionChangesBlocked: false,
          }),
        }),
      );
    });

    it("passes the subscription changes blocked flag from billing metadata", async () => {
      const mockDialogRef = { closed: of(MemberDialogResult.Saved) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      await service.openInviteDialog(
        mockOrganization,
        {
          ...mockBillingMetadata,
          subscriptionChangesBlocked: true,
        } as OrganizationBillingMetadataResponse,
        [],
      );

      expect(dialogService.open).toHaveBeenCalledWith(
        InviteMembersDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({ subscriptionChangesBlocked: true }),
        }),
      );
    });
  });

  describe("openEditDialog", () => {
    it("should open the edit dialog with correct parameters", async () => {
      const mockDialogRef = { closed: of(MemberDialogResult.Saved) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const result = await service.openEditDialog(mockUser, mockOrganization, mockBillingMetadata);

      expect(dialogService.open).toHaveBeenCalledWith(
        EditMemberDialogComponent,
        expect.objectContaining({
          data: {
            readonly: false,
            member: mockUser,
            organization: mockOrganization,
            isOnSecretsManagerStandalone: false,
            initialTab: MemberDialogTab.Details,
          },
        }),
      );
      expect(result).toBe(MemberDialogResult.Saved);
    });

    it("should use custom initial tab when provided", async () => {
      const mockDialogRef = { closed: of(MemberDialogResult.Saved) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      await service.openEditDialog(
        mockUser,
        mockOrganization,
        mockBillingMetadata,
        MemberDialogTab.Collections,
      );

      expect(dialogService.open).toHaveBeenCalledWith(
        EditMemberDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({
            initialTab: MemberDialogTab.Collections,
          }),
        }),
      );
    });

    it("opens the dialog read-only for an admin who can't manage users", async () => {
      dialogService.open.mockReturnValue({ closed: of(MemberDialogResult.Canceled) } as any);
      const readOnlyOrganization = { ...mockOrganization, canManageUsers: false } as Organization;

      await service.openEditDialog(mockUser, readOnlyOrganization, mockBillingMetadata);

      expect(dialogService.open).toHaveBeenCalledWith(
        EditMemberDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({ readonly: true, member: mockUser }),
        }),
      );
    });

    it("should return Canceled when dialog is closed without result", async () => {
      const mockDialogRef = { closed: of(null) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const result = await service.openEditDialog(mockUser, mockOrganization, mockBillingMetadata);

      expect(result).toBe(MemberDialogResult.Canceled);
    });
  });

  describe("openAccountRecoveryDialog", () => {
    const expectedData = {
      name: "Test User",
      email: "test@example.com",
      organizationId: "org-id",
      organizationUserId: "user-id",
      organizationUserType: OrganizationUserType.User,
      twoFactorEnabled: false,
    };

    it("should open the account recovery dialog", async () => {
      const mockDialogRef = { closed: of("recovered") };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const result = await service.openAccountRecoveryDialog(mockUser, mockOrganization);

      expect(dialogService.open).toHaveBeenCalledWith(
        AccountRecoveryDialogComponent,
        expect.objectContaining({ data: expectedData }),
      );
      expect(result).toBe("recovered");
    });

    it("should return Ok when dialog is closed without result", async () => {
      const mockDialogRef = { closed: of(null) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const result = await service.openAccountRecoveryDialog(mockUser, mockOrganization);

      expect(result).toBe("ok");
    });
  });

  describe("openBulkConfirmDialog", () => {
    it("should open bulk confirm dialog with correct parameters", async () => {
      const mockDialogRef = { closed: of(undefined) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const users = [mockUser];
      await service.openBulkConfirmDialog(mockOrganization, users);

      expect(dialogService.open).toHaveBeenCalledWith(
        BulkConfirmDialogComponent,
        expect.objectContaining({
          data: {
            organization: mockOrganization,
            users: users,
          },
        }),
      );
    });
  });

  describe("openBulkConfirmFingerprintDialog", () => {
    const rows = () => [{ member: mockUser, fingerprint: "alpha-bravo" }];

    it("opens the fingerprint dialog with the rows and resolves true on Confirm members", async () => {
      dialogService.open.mockReturnValue({ closed: of(true) } as any);

      const approved = await service.openBulkConfirmFingerprintDialog(rows());

      expect(dialogService.open).toHaveBeenCalledWith(BulkConfirmFingerprintDialogComponent, {
        data: { rows: rows() },
      });
      expect(approved).toBe(true);
    });

    it.each([false, undefined])("resolves false when closed with %s", async (closedWith) => {
      dialogService.open.mockReturnValue({ closed: of(closedWith) } as any);

      await expect(service.openBulkConfirmFingerprintDialog(rows())).resolves.toBe(false);
    });
  });

  describe("openBulkAddToProductDialog", () => {
    it("opens the dialog with the product and members and resolves true on Add members", async () => {
      dialogService.open.mockReturnValue({ closed: of(true) } as any);

      const approved = await service.openBulkAddToProductDialog({
        product: "secretsManager",
        members: [mockUser],
      });

      expect(dialogService.open).toHaveBeenCalledWith(BulkAddToProductDialogComponent, {
        data: { product: "secretsManager", members: [mockUser] },
      });
      expect(approved).toBe(true);
    });

    it.each([false, undefined])("resolves false when closed with %s", async (closedWith) => {
      dialogService.open.mockReturnValue({ closed: of(closedWith) } as any);

      await expect(
        service.openBulkAddToProductDialog({ product: "privilegedControls", members: [mockUser] }),
      ).resolves.toBe(false);
    });
  });

  describe("openBulkRemoveDialog", () => {
    it("should open bulk remove dialog with correct parameters", async () => {
      const mockDialogRef = { closed: of(undefined) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const users = [mockUser];
      await service.openBulkRemoveDialog(mockOrganization, users);

      expect(dialogService.open).toHaveBeenCalledWith(
        BulkRemoveDialogComponent,
        expect.objectContaining({
          data: {
            organizationId: mockOrganization.id,
            users: users,
          },
        }),
      );
    });
  });

  describe("openBulkDeleteDialog", () => {
    it("should open bulk delete dialog when warning already acknowledged", async () => {
      deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(true));

      const mockDialogRef = { closed: of(undefined) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const users = [mockUser];
      await service.openBulkDeleteDialog(mockOrganization, users);

      expect(dialogService.open).toHaveBeenCalledWith(
        BulkDeleteDialogComponent,
        expect.objectContaining({
          data: {
            organizationId: mockOrganization.id,
            users: users,
          },
        }),
      );
      expect(deleteManagedMemberWarningService.showWarning).not.toHaveBeenCalled();
    });

    it("should show warning before opening dialog for enterprise organizations", async () => {
      deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(false));
      deleteManagedMemberWarningService.showWarning.mockResolvedValue(true);

      const mockDialogRef = { closed: of(undefined) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const users = [mockUser];
      await service.openBulkDeleteDialog(mockOrganization, users);

      expect(deleteManagedMemberWarningService.showWarning).toHaveBeenCalled();
      expect(dialogService.open).toHaveBeenCalled();
    });

    it("should not open dialog if warning is not acknowledged", async () => {
      deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(false));
      deleteManagedMemberWarningService.showWarning.mockResolvedValue(false);

      const users = [mockUser];
      await service.openBulkDeleteDialog(mockOrganization, users);

      expect(deleteManagedMemberWarningService.showWarning).toHaveBeenCalled();
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("should skip warning for organizations that cannot claim domains", async () => {
      const noDomainsOrg = {
        ...mockOrganization,
        useOrganizationDomains: false,
      } as Organization;

      deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(false));

      const mockDialogRef = { closed: of(undefined) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const users = [mockUser];
      await service.openBulkDeleteDialog(noDomainsOrg, users);

      expect(deleteManagedMemberWarningService.showWarning).not.toHaveBeenCalled();
      expect(dialogService.open).toHaveBeenCalled();
    });
  });

  describe("openBulkRestoreRevokeDialog", () => {
    it("should open bulk restore revoke dialog with correct parameters for revoking", async () => {
      const mockDialogRef = { closed: of(undefined) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const users = [mockUser];
      await service.openBulkRestoreRevokeDialog(mockOrganization, users, true);

      expect(dialogService.open).toHaveBeenCalledWith(
        BulkRestoreRevokeComponent,
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: mockOrganization.id,
            users: users,
            isRevoking: true,
          }),
        }),
      );
    });

    it("should open bulk restore revoke dialog with correct parameters for restoring", async () => {
      const mockDialogRef = { closed: of(undefined) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const users = [mockUser];
      await service.openBulkRestoreRevokeDialog(mockOrganization, users, false);

      expect(dialogService.open).toHaveBeenCalledWith(
        BulkRestoreRevokeComponent,
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: mockOrganization.id,
            users: users,
            isRevoking: false,
          }),
        }),
      );
    });
  });

  describe("openBulkActionFailureDialog", () => {
    it("should list only the failed members under the action's title and summary", async () => {
      dialogService.open.mockReturnValue({ closed: of(undefined) } as any);
      const failed = [{ id: mockUser.id, error: "Already accepted" }];

      await service.openBulkActionFailureDialog([mockUser], failed, "1 invite didn't send", {
        failed: "1 invite didn't send",
        succeeded: "1 invite sent",
      });

      expect(dialogService.open).toHaveBeenCalledWith(
        BulkStatusComponent,
        expect.objectContaining({
          data: expect.objectContaining({
            users: [mockUser],
            filteredUsers: [mockUser],
            title: "1 invite didn't send",
            summary: { failed: "1 invite didn't send", succeeded: "1 invite sent" },
          }),
        }),
      );
      const { data } = dialogService.open.mock.calls[0][1] as any;
      await expect(data.request).resolves.toEqual(failed);
    });

    it("should offer the retry button and report whether the admin chose it", async () => {
      dialogService.open.mockReturnValue({ closed: of(true) } as any);

      const retry = await service.openBulkActionFailureDialog(
        [mockUser],
        [{ id: mockUser.id, error: "Mail failed" }],
        "1 invite didn't send",
        { failed: "1 invite didn't send", succeeded: "0 invites sent" },
        "Try sending again",
      );

      expect(retry).toBe(true);
      expect(dialogService.open).toHaveBeenCalledWith(
        BulkStatusComponent,
        expect.objectContaining({
          data: expect.objectContaining({ retryLabel: "Try sending again" }),
        }),
      );
    });

    it("should report no retry when the admin closes the dialog", async () => {
      dialogService.open.mockReturnValue({ closed: of(undefined) } as any);

      const retry = await service.openBulkActionFailureDialog(
        [mockUser],
        [{ id: mockUser.id, error: "Mail failed" }],
        "1 invite didn't send",
        { failed: "1 invite didn't send", succeeded: "0 invites sent" },
      );

      expect(retry).toBe(false);
    });
  });

  describe("openMemberActionConfirm", () => {
    const params = (action: "revoke" | "remove" | "delete") => ({
      action,
      members: [mockUser],
      selfExcluded: false,
      organizationName: "Acme",
    });

    it.each(["revoke", "remove", "delete"] as const)(
      "opens the confirmation for %s without the delete warning",
      async (action) => {
        deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(false));
        dialogService.open.mockReturnValue({ closed: of(true) } as any);

        const result = await service.openMemberActionConfirm(params(action));

        expect(result).toBe(true);
        expect(dialogService.open).toHaveBeenCalledTimes(1);
        expect(dialogService.open).toHaveBeenCalledWith(MemberActionConfirmDialogComponent, {
          data: params(action),
        });
        expect(deleteManagedMemberWarningService.showWarning).not.toHaveBeenCalled();
        expect(deleteManagedMemberWarningService.acknowledgeWarning).not.toHaveBeenCalled();
      },
    );

    it("resolves false when the dialog is cancelled or dismissed", async () => {
      dialogService.open.mockReturnValue({ closed: of(undefined) } as any);

      expect(await service.openMemberActionConfirm(params("remove"))).toBe(false);
    });
  });

  describe("openBulkEnableSecretsManagerDialog", () => {
    it("should open dialog with eligible users only", async () => {
      const mockDialogRef = { closed: of(undefined) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const user1 = { ...mockUser, accessSecretsManager: false } as OrganizationUserView;
      const user2 = {
        ...mockUser,
        id: "user-2",
        accessSecretsManager: true,
      } as OrganizationUserView;
      const users = [user1, user2];

      await service.openBulkEnableSecretsManagerDialog(mockOrganization, users);

      expect(dialogService.open).toHaveBeenCalledWith(
        BulkEnableSecretsManagerDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({
            orgId: mockOrganization.id,
            users: [user1],
          }),
        }),
      );
    });

    it("should show error toast when no eligible users", async () => {
      i18nService.t.mockImplementation((key) => key);

      const user1 = { ...mockUser, accessSecretsManager: true } as OrganizationUserView;
      const users = [user1];

      await service.openBulkEnableSecretsManagerDialog(mockOrganization, users);

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: "errorOccurred",
        message: "noSelectedUsersApplicable",
      });
      expect(dialogService.open).not.toHaveBeenCalled();
    });
  });

  describe("openBulkActivatePrivilegedControlsDialog", () => {
    it("should open dialog with eligible users only", async () => {
      const mockDialogRef = { closed: of(undefined) };
      dialogService.open.mockReturnValue(mockDialogRef as any);

      const user1 = { ...mockUser, accessPam: false } as OrganizationUserView;
      const user2 = {
        ...mockUser,
        id: "user-2",
        accessPam: true,
      } as OrganizationUserView;
      const users = [user1, user2];

      await service.openBulkActivatePrivilegedControlsDialog(mockOrganization, users);

      expect(dialogService.open).toHaveBeenCalledWith(
        BulkEnablePrivilegedControlsDialogComponent,
        expect.objectContaining({
          data: expect.objectContaining({
            orgId: mockOrganization.id,
            users: [user1],
          }),
        }),
      );
    });

    it("should show error toast when no eligible users", async () => {
      i18nService.t.mockImplementation((key) => key);

      const user1 = { ...mockUser, accessPam: true } as OrganizationUserView;
      const users = [user1];

      await service.openBulkActivatePrivilegedControlsDialog(mockOrganization, users);

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: "errorOccurred",
        message: "noSelectedUsersApplicable",
      });
      expect(dialogService.open).not.toHaveBeenCalled();
    });
  });

  describe("openEventsDialog", () => {
    it("should open events dialog with correct parameters", () => {
      service.openEventsDialog(mockUser, mockOrganization);

      expect(dialogService.open).toHaveBeenCalledWith(
        EntityEventsComponent,
        expect.objectContaining({
          data: {
            name: "Test User",
            organizationId: mockOrganization.id,
            entityId: mockUser.id,
            showUser: false,
            entity: "user",
          },
        }),
      );
    });
  });

  describe("openRemoveUserConfirmationDialog", () => {
    it("should return true when user confirms removal", async () => {
      dialogService.openSimpleDialog.mockResolvedValue(true);

      const result = await service.openRemoveUserConfirmationDialog(mockUser);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith({
        title: {
          key: "removeUserIdAccess",
          placeholders: ["Test User"],
        },
        content: { key: "removeOrgUserConfirmation" },
        type: "warning",
      });
      expect(result).toBe(true);
    });

    it("should show key connector warning when user uses key connector", async () => {
      const keyConnectorUser = { ...mockUser, usesKeyConnector: true } as OrganizationUserView;
      dialogService.openSimpleDialog.mockResolvedValue(true);

      await service.openRemoveUserConfirmationDialog(keyConnectorUser);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          content: { key: "removeUserConfirmationKeyConnector" },
        }),
      );
    });

    it("should return false when user cancels confirmation", async () => {
      dialogService.openSimpleDialog.mockResolvedValue(false);

      const result = await service.openRemoveUserConfirmationDialog(mockUser);

      expect(result).toBe(false);
    });

    it("should show no master password warning for confirmed users without master password", async () => {
      const noMpUser = {
        ...mockUser,
        status: OrganizationUserStatusType.Confirmed,
        hasMasterPassword: false,
      } as OrganizationUserView;

      dialogService.openSimpleDialog.mockResolvedValueOnce(true).mockResolvedValueOnce(true);

      const result = await service.openRemoveUserConfirmationDialog(noMpUser);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(2);
      expect(dialogService.openSimpleDialog).toHaveBeenLastCalledWith({
        title: {
          key: "removeOrgUserNoMasterPasswordTitle",
        },
        content: {
          key: "removeOrgUserNoMasterPasswordDesc",
          placeholders: ["Test User"],
        },
        type: "warning",
      });
      expect(result).toBe(true);
    });

    it("should not show no master password warning for staged users", async () => {
      const stagedUser = {
        ...mockUser,
        status: OrganizationUserStatusType.Staged,
        hasMasterPassword: false,
      } as OrganizationUserView;

      dialogService.openSimpleDialog.mockResolvedValue(true);

      const result = await service.openRemoveUserConfirmationDialog(stagedUser);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
      expect(result).toBe(true);
    });
  });

  describe("openRevokeUserConfirmationDialog", () => {
    it("should return true when user confirms revocation", async () => {
      i18nService.t.mockReturnValue("Revoke user confirmation");
      dialogService.openSimpleDialog.mockResolvedValue(true);

      const result = await service.openRevokeUserConfirmationDialog(mockUser);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith({
        title: { key: "revokeAccess", placeholders: ["Test User"] },
        content: "Revoke user confirmation",
        acceptButtonText: { key: "revokeAccess" },
        type: "warning",
      });
      expect(result).toBe(true);
    });

    it("should return false when user cancels confirmation", async () => {
      i18nService.t.mockReturnValue("Revoke user confirmation");
      dialogService.openSimpleDialog.mockResolvedValue(false);

      const result = await service.openRevokeUserConfirmationDialog(mockUser);

      expect(result).toBe(false);
    });

    it("should show no master password warning for confirmed users without master password", async () => {
      const noMpUser = {
        ...mockUser,
        status: OrganizationUserStatusType.Confirmed,
        hasMasterPassword: false,
      } as OrganizationUserView;

      i18nService.t.mockReturnValue("Revoke user confirmation");
      dialogService.openSimpleDialog.mockResolvedValueOnce(true).mockResolvedValueOnce(true);

      const result = await service.openRevokeUserConfirmationDialog(noMpUser);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(2);
      expect(result).toBe(true);
    });

    it("should not show no master password warning for staged users", async () => {
      const stagedUser = {
        ...mockUser,
        status: OrganizationUserStatusType.Staged,
        hasMasterPassword: false,
      } as OrganizationUserView;

      i18nService.t.mockReturnValue("Revoke user confirmation");
      dialogService.openSimpleDialog.mockResolvedValue(true);

      const result = await service.openRevokeUserConfirmationDialog(stagedUser);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
      expect(result).toBe(true);
    });
  });

  describe("openDeleteUserConfirmationDialog", () => {
    it("should return true when user confirms deletion", async () => {
      deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(true));
      dialogService.openSimpleDialog.mockResolvedValue(true);

      const result = await service.openDeleteUserConfirmationDialog(mockUser, mockOrganization);

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith({
        title: {
          key: "deleteOrganizationUser",
          placeholders: ["Test User"],
        },
        content: {
          key: "deleteOrganizationUserWarningDescSharedFolders",
          placeholders: ["Test User"],
        },
        type: "warning",
        acceptButtonText: { key: "delete" },
        cancelButtonText: { key: "cancel" },
      });
      expect(deleteManagedMemberWarningService.acknowledgeWarning).toHaveBeenCalledWith(
        mockOrganization.id,
      );
      expect(result).toBe(true);
    });

    it("should show warning before deletion for enterprise organizations", async () => {
      deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(false));
      deleteManagedMemberWarningService.showWarning.mockResolvedValue(true);
      dialogService.openSimpleDialog.mockResolvedValue(true);

      const result = await service.openDeleteUserConfirmationDialog(mockUser, mockOrganization);

      expect(deleteManagedMemberWarningService.showWarning).toHaveBeenCalled();
      expect(dialogService.openSimpleDialog).toHaveBeenCalled();
      expect(result).toBe(true);
    });

    it("should return false if warning is not acknowledged", async () => {
      deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(false));
      deleteManagedMemberWarningService.showWarning.mockResolvedValue(false);

      const result = await service.openDeleteUserConfirmationDialog(mockUser, mockOrganization);

      expect(deleteManagedMemberWarningService.showWarning).toHaveBeenCalled();
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
      expect(result).toBe(false);
    });

    it("should skip warning for organizations that cannot claim domains", async () => {
      const noDomainsOrg = {
        ...mockOrganization,
        useOrganizationDomains: false,
      } as Organization;

      deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(false));
      dialogService.openSimpleDialog.mockResolvedValue(true);

      const result = await service.openDeleteUserConfirmationDialog(mockUser, noDomainsOrg);

      expect(deleteManagedMemberWarningService.showWarning).not.toHaveBeenCalled();
      expect(dialogService.openSimpleDialog).toHaveBeenCalled();
      expect(result).toBe(true);
    });

    it("should return false when user cancels confirmation", async () => {
      deleteManagedMemberWarningService.warningAcknowledged.mockReturnValue(of(true));
      dialogService.openSimpleDialog.mockResolvedValue(false);

      const result = await service.openDeleteUserConfirmationDialog(mockUser, mockOrganization);

      expect(result).toBe(false);
      expect(deleteManagedMemberWarningService.acknowledgeWarning).not.toHaveBeenCalled();
    });
  });
});
