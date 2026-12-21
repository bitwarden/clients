// Polyfill for Symbol.dispose required by the service's use of `using`
import "core-js/proposals/explicit-resource-management";

import { TestBed } from "@angular/core/testing";
import { MockProxy, mock } from "jest-mock-extended";
import { firstValueFrom, of, throwError } from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserInviteRequest,
  OrganizationUserService,
} from "@bitwarden/admin-console/common";
import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationManagementPreferencesService } from "@bitwarden/common/admin-console/abstractions/organization-management-preferences/organization-management-preferences.service";
import {
  OrganizationUserType,
  OrganizationUserStatusType,
} from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { OrganizationMetadataServiceAbstraction } from "@bitwarden/common/billing/abstractions/organization-metadata.service.abstraction";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { OrgKey } from "@bitwarden/common/types/key";
import { DialogService } from "@bitwarden/components";
import { newGuid } from "@bitwarden/guid";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, LegacyCompatKeyService } from "@bitwarden/legacy-crypto";
import {
  OrganizationUserBulkResponse,
  OrganizationUserId,
  UnsignedSharedKeyNamespace,
} from "@bitwarden/sdk-internal";

import { OrganizationUserView } from "../../../core/views/organization-user.view";
import { MemberDialogManagerService } from "../member-dialog-manager/member-dialog-manager.service";

import { MemberActionsService } from "./member-actions.service";
import { BulkActionResult, ConfirmKey, REQUESTS_PER_BATCH } from "./member-actions.types";

describe("MemberActionsService", () => {
  let service: MemberActionsService;
  let organizationUserApiService: MockProxy<OrganizationUserApiService>;
  let organizationUserService: MockProxy<OrganizationUserService>;
  let organizationMetadataService: MockProxy<OrganizationMetadataServiceAbstraction>;
  let memberDialogManager: MockProxy<MemberDialogManagerService>;
  let sdkService: MockProxy<SdkService>;
  let i18nService: MockProxy<I18nService>;
  let keyService: MockProxy<KeyService>;
  let legacyCompatKeyService: MockProxy<LegacyCompatKeyService>;
  let encryptService: MockProxy<EncryptService>;
  let membersClient: {
    send_staged_invites: jest.Mock;
    bulk_enable_secrets_manager: jest.Mock;
    bulk_enable_pam: jest.Mock;
    bulk_reinvite: jest.Mock;
    reinvite: jest.Mock;
  };
  let accountRecoveryMemberClient: {
    get_organization_public_key_fingerprint: jest.Mock;
    enroll_in_account_recovery: jest.Mock;
    withdraw_from_account_recovery: jest.Mock;
  };
  let accountRecoveryAdministratorClient: { recover_account: jest.Mock };
  let disposeClient: jest.Mock;

  const activeUserId = newGuid();
  const organizationId = newGuid() as OrganizationId;
  const userIdToManage = newGuid();

  let mockOrganization: Organization;
  let mockOrgUser: OrganizationUserView;

  beforeEach(() => {
    organizationUserApiService = mock<OrganizationUserApiService>();
    organizationUserService = mock<OrganizationUserService>();
    organizationMetadataService = mock<OrganizationMetadataServiceAbstraction>();
    memberDialogManager = mock<MemberDialogManagerService>();
    i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key) => key);
    keyService = mock<KeyService>();
    legacyCompatKeyService = mock<LegacyCompatKeyService>();
    encryptService = mock<EncryptService>();

    membersClient = {
      send_staged_invites: jest.fn(),
      bulk_enable_secrets_manager: jest.fn(),
      bulk_enable_pam: jest.fn(),
      bulk_reinvite: jest.fn(),
      reinvite: jest.fn(),
    };
    accountRecoveryMemberClient = {
      get_organization_public_key_fingerprint: jest.fn(),
      enroll_in_account_recovery: jest.fn(),
      withdraw_from_account_recovery: jest.fn(),
    };
    accountRecoveryAdministratorClient = { recover_account: jest.fn() };
    disposeClient = jest.fn();
    const clientRef = {
      value: {
        organization_users_management: () => membersClient,
        account_recovery_member: () => accountRecoveryMemberClient,
        account_recovery_administrator: () => accountRecoveryAdministratorClient,
      },
      [Symbol.dispose]: disposeClient,
    };
    sdkService = mock<SdkService>();
    sdkService.userClient$.mockReturnValue(of({ take: () => clientRef } as any));

    mockOrganization = {
      id: organizationId,
      type: OrganizationUserType.Owner,
      canManageUsersPassword: true,
      hasPublicAndPrivateKeys: true,
      useResetPassword: true,
    } as Organization;

    mockOrgUser = {
      id: userIdToManage,
      userId: userIdToManage,
      type: OrganizationUserType.User,
      status: OrganizationUserStatusType.Confirmed,
      resetPasswordEnrolled: true,
    } as OrganizationUserView;

    TestBed.configureTestingModule({
      providers: [
        MemberActionsService,
        { provide: OrganizationUserApiService, useValue: organizationUserApiService },
        { provide: OrganizationUserService, useValue: organizationUserService },
        {
          provide: OrganizationMetadataServiceAbstraction,
          useValue: organizationMetadataService,
        },
        { provide: ApiService, useValue: mock<ApiService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: KeyService, useValue: keyService },
        { provide: LegacyCompatKeyService, useValue: legacyCompatKeyService },
        { provide: EncryptService, useValue: encryptService },
        { provide: LogService, useValue: mock<LogService>() },
        {
          provide: OrganizationManagementPreferencesService,
          useValue: mock<OrganizationManagementPreferencesService>(),
        },
        { provide: UserNamePipe, useValue: mock<UserNamePipe>() },
        { provide: MemberDialogManagerService, useValue: memberDialogManager },
        { provide: I18nService, useValue: i18nService },
        { provide: SdkService, useValue: sdkService },
        {
          provide: AccountService,
          useValue: { activeAccount$: of({ id: activeUserId }) } as unknown as AccountService,
        },
      ],
    });

    service = TestBed.inject(MemberActionsService);
  });

  describe("invite", () => {
    it("should successfully invite a user", async () => {
      organizationUserApiService.postOrganizationUserInvite.mockResolvedValue(undefined);

      const request = new OrganizationUserInviteRequest({
        emails: ["test@example.com"],
        type: OrganizationUserType.User,
        accessSecretsManager: false,
        collections: [],
        groups: [],
        permissions: {} as any,
      });

      const result = await service.invite(organizationId, request);

      expect(result).toEqual({ success: true });
      expect(organizationUserApiService.postOrganizationUserInvite).toHaveBeenCalledWith(
        organizationId,
        request,
      );
    });

    it("should handle invite errors", async () => {
      const errorMessage = "Invitation failed";
      organizationUserApiService.postOrganizationUserInvite.mockRejectedValue(
        new Error(errorMessage),
      );

      const request = new OrganizationUserInviteRequest({
        emails: ["test@example.com"],
        type: OrganizationUserType.User,
        accessSecretsManager: false,
        collections: [],
        groups: [],
        permissions: {} as any,
      });

      const result = await service.invite(organizationId, request);

      expect(result).toEqual({ success: false, error: errorMessage });
    });
  });

  describe("removeUser", () => {
    it("should successfully remove a user", async () => {
      organizationUserApiService.removeOrganizationUser.mockResolvedValue(undefined);

      const result = await service.removeUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: true });
      expect(organizationUserApiService.removeOrganizationUser).toHaveBeenCalledWith(
        organizationId,
        userIdToManage,
      );
    });

    it("should handle remove errors", async () => {
      const errorMessage = "Remove failed";
      organizationUserApiService.removeOrganizationUser.mockRejectedValue(new Error(errorMessage));

      const result = await service.removeUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: false, error: errorMessage });
    });

    it("should show a generic message when the error response has no message", async () => {
      organizationUserApiService.removeOrganizationUser.mockRejectedValue(
        new ErrorResponse({}, 400),
      );

      const result = await service.removeUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: false, error: "unexpectedError" });
    });

    it("should show the first validation error when the error response has no message", async () => {
      organizationUserApiService.removeOrganizationUser.mockRejectedValue(
        new ErrorResponse({ validationErrors: { email: ["Email is invalid."] } }, 400),
      );

      const result = await service.removeUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: false, error: "Email is invalid." });
    });

    it("should show a generic message when a non-Error object is thrown", async () => {
      organizationUserApiService.removeOrganizationUser.mockRejectedValue({ status: 500 });

      const result = await service.removeUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: false, error: "unexpectedError" });
    });
  });

  describe("revokeUser", () => {
    it("should successfully revoke a user", async () => {
      organizationUserApiService.revokeOrganizationUser.mockResolvedValue(undefined);

      const result = await service.revokeUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: true });
      expect(organizationUserApiService.revokeOrganizationUser).toHaveBeenCalledWith(
        organizationId,
        userIdToManage,
      );
    });

    it("should handle revoke errors", async () => {
      const errorMessage = "Revoke failed";
      organizationUserApiService.revokeOrganizationUser.mockRejectedValue(new Error(errorMessage));

      const result = await service.revokeUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: false, error: errorMessage });
    });
  });

  describe("restoreUser", () => {
    it("should call organizationUserService.restoreUser", async () => {
      organizationUserService.restoreUser.mockReturnValue(of(undefined));

      const result = await service.restoreUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: true });
      expect(organizationUserService.restoreUser).toHaveBeenCalledWith(
        mockOrganization,
        userIdToManage,
      );
    });

    it("should handle errors from organizationUserService.restoreUser", async () => {
      const errorMessage = "Restore failed";
      organizationUserService.restoreUser.mockReturnValue(
        throwError(() => new Error(errorMessage)),
      );

      const result = await service.restoreUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: false, error: errorMessage });
    });
  });

  describe("deleteUser", () => {
    it("should successfully delete a user", async () => {
      organizationUserApiService.deleteOrganizationUser.mockResolvedValue(undefined);

      const result = await service.deleteUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: true });
      expect(organizationUserApiService.deleteOrganizationUser).toHaveBeenCalledWith(
        organizationId,
        userIdToManage,
      );
    });

    it("should handle delete errors", async () => {
      const errorMessage = "Delete failed";
      organizationUserApiService.deleteOrganizationUser.mockRejectedValue(new Error(errorMessage));

      const result = await service.deleteUser(mockOrganization, userIdToManage);

      expect(result).toEqual({ success: false, error: errorMessage });
    });
  });

  /** A row of the SDK's bulk response; `error` is absent when the member succeeded. */
  const memberOutcome = (id: string, error?: string): OrganizationUserBulkResponse => ({
    id: id as OrganizationUserId,
    error,
  });

  const sdkRequestFailure = (serverMessage: string) =>
    new Error(
      `error in response: status code 400 Bad Request: {"message":"${serverMessage}","validationErrors":null}`,
    );

  describe("reinviteUser", () => {
    it("should successfully reinvite a user", async () => {
      membersClient.reinvite.mockResolvedValue(undefined);

      const result = await firstValueFrom(service.reinviteUser(mockOrganization, userIdToManage));

      expect(result).toEqual({ success: true });
      expect(membersClient.reinvite).toHaveBeenCalledWith(organizationId, userIdToManage);
    });

    it("should handle reinvite errors", async () => {
      const errorMessage = "Reinvite failed";
      membersClient.reinvite.mockRejectedValue(new Error(errorMessage));

      const result = await firstValueFrom(service.reinviteUser(mockOrganization, userIdToManage));

      expect(result).toEqual({ success: false, error: errorMessage });
    });

    it("should surface the server message when the SDK rejects the request", async () => {
      membersClient.reinvite.mockRejectedValue(sdkRequestFailure("User invalid."));

      const result = await firstValueFrom(service.reinviteUser(mockOrganization, userIdToManage));

      expect(result).toEqual({ success: false, error: "User invalid." });
    });

    it("should surface the first validation error when the SDK response has no message", async () => {
      membersClient.reinvite.mockRejectedValue(
        new Error(
          'error in response: status code 400 Bad Request: {"validationErrors":{"id":["User invalid."]}}',
        ),
      );

      const result = await firstValueFrom(service.reinviteUser(mockOrganization, userIdToManage));

      expect(result).toEqual({ success: false, error: "User invalid." });
    });

    it("should show a generic message when the SDK rejects with a non-Error object", async () => {
      membersClient.reinvite.mockRejectedValue({});

      const result = await firstValueFrom(service.reinviteUser(mockOrganization, userIdToManage));

      expect(result).toEqual({ success: false, error: "unexpectedError" });
    });
  });

  describe("sendInvite", () => {
    it("should send invites to the given staged members", async () => {
      membersClient.send_staged_invites.mockResolvedValue([memberOutcome(userIdToManage)]);

      const result = await firstValueFrom(service.sendInvite(mockOrganization, userIdToManage));

      expect(result).toEqual({ success: true });
      expect(membersClient.send_staged_invites).toHaveBeenCalledWith(organizationId, [
        userIdToManage,
      ]);
    });

    it("should use the active user's SDK client and release it afterwards", async () => {
      membersClient.send_staged_invites.mockResolvedValue([memberOutcome(userIdToManage)]);

      await firstValueFrom(service.sendInvite(mockOrganization, userIdToManage));

      expect(sdkService.userClient$).toHaveBeenCalledWith(activeUserId);
      expect(disposeClient).toHaveBeenCalled();
    });

    it("should refresh the metadata cache because promotion occupies a seat", async () => {
      membersClient.send_staged_invites.mockResolvedValue([memberOutcome(userIdToManage)]);

      await firstValueFrom(service.sendInvite(mockOrganization, userIdToManage));

      expect(organizationMetadataService.refreshMetadataCache).toHaveBeenCalled();
    });

    it("should surface a per-member error reported by the server", async () => {
      membersClient.send_staged_invites.mockResolvedValue([
        memberOutcome(userIdToManage, "Only staged members can be sent an invitation."),
      ]);

      const result = await firstValueFrom(service.sendInvite(mockOrganization, userIdToManage));

      expect(result).toEqual({
        success: false,
        error: "Only staged members can be sent an invitation.",
      });
      expect(organizationMetadataService.refreshMetadataCache).not.toHaveBeenCalled();
    });

    it("should handle send invite errors", async () => {
      const errorMessage = "Send invite failed";
      membersClient.send_staged_invites.mockRejectedValue(new Error(errorMessage));

      const result = await firstValueFrom(service.sendInvite(mockOrganization, userIdToManage));

      expect(result).toEqual({ success: false, error: errorMessage });
      expect(organizationMetadataService.refreshMetadataCache).not.toHaveBeenCalled();
    });
  });

  describe("bulkSendInvite", () => {
    const stagedUserId = userIdToManage;
    const skippedUserId = newGuid();

    it("should split the response into successful and failed members", async () => {
      membersClient.send_staged_invites.mockResolvedValue([
        memberOutcome(stagedUserId),
        memberOutcome(skippedUserId, "Only staged members can be sent an invitation."),
      ]);

      const result = await firstValueFrom(
        service.bulkSendInvite(mockOrganization, [stagedUserId, skippedUserId]),
      );

      expect(result.successful.map((r) => r.id)).toEqual([stagedUserId]);
      expect(result.failed).toEqual([
        { id: skippedUserId, error: "Only staged members can be sent an invitation." },
      ]);
      expect(organizationMetadataService.refreshMetadataCache).toHaveBeenCalled();
    });

    it("should not refresh the metadata cache when no member was invited", async () => {
      membersClient.send_staged_invites.mockResolvedValue([
        memberOutcome(skippedUserId, "Only staged members can be sent an invitation."),
      ]);

      const result = await firstValueFrom(
        service.bulkSendInvite(mockOrganization, [skippedUserId]),
      );

      expect(result.successful).toHaveLength(0);
      expect(organizationMetadataService.refreshMetadataCache).not.toHaveBeenCalled();
    });

    it("should fail every member when the request throws", async () => {
      membersClient.send_staged_invites.mockRejectedValue(new Error("Seat limit reached"));

      const result = await firstValueFrom(
        service.bulkSendInvite(mockOrganization, [stagedUserId, skippedUserId]),
      );

      expect(result.successful).toHaveLength(0);
      expect(result.failed).toEqual([
        { id: stagedUserId, error: "Seat limit reached" },
        { id: skippedUserId, error: "Seat limit reached" },
      ]);
    });

    it("should surface the server message when the SDK rejects the whole request", async () => {
      membersClient.send_staged_invites.mockRejectedValue(
        sdkRequestFailure("Seat limit has been reached."),
      );

      const result = await firstValueFrom(
        service.bulkSendInvite(mockOrganization, [stagedUserId, skippedUserId]),
      );

      expect(result.failed.map((f) => f.error)).toEqual([
        "Seat limit has been reached.",
        "Seat limit has been reached.",
      ]);
    });
  });

  describe.each([
    {
      method: "bulkEnableSecretsManager",
      sdkMethod: "bulk_enable_secrets_manager",
      run: (s: MemberActionsService, ids: string[]) =>
        s.bulkEnableSecretsManager(mockOrganization, ids),
    },
    {
      method: "bulkEnablePam",
      sdkMethod: "bulk_enable_pam",
      run: (s: MemberActionsService, ids: string[]) => s.bulkEnablePam(mockOrganization, ids),
    },
  ] as const)("$method", ({ sdkMethod, run }) => {
    const addedId = userIdToManage;
    const skippedId = newGuid();

    it("sends every member to the SDK and splits the response into successful and failed", async () => {
      membersClient[sdkMethod].mockResolvedValue([
        memberOutcome(addedId),
        memberOutcome(skippedId, "Member already has access."),
      ]);

      const result = await firstValueFrom(run(service, [addedId, skippedId]));

      expect(membersClient[sdkMethod]).toHaveBeenCalledWith(organizationId, [addedId, skippedId]);
      expect(result.successful.map((r) => r.id)).toEqual([addedId]);
      expect(result.failed).toEqual([{ id: skippedId, error: "Member already has access." }]);
      expect(organizationMetadataService.refreshMetadataCache).toHaveBeenCalled();
      expect(disposeClient).toHaveBeenCalled();
    });

    it("doesn't refresh the metadata cache when no member was added", async () => {
      membersClient[sdkMethod].mockResolvedValue([
        memberOutcome(skippedId, "Member already has access."),
      ]);

      await firstValueFrom(run(service, [skippedId]));

      expect(organizationMetadataService.refreshMetadataCache).not.toHaveBeenCalled();
    });

    it("fails every member with the server message when the request is rejected as a whole", async () => {
      membersClient[sdkMethod].mockRejectedValue(
        sdkRequestFailure("You have reached the maximum number of Secrets Manager seats."),
      );

      const result = await firstValueFrom(run(service, [addedId, skippedId]));

      expect(result.successful).toHaveLength(0);
      expect(result.failed).toEqual([
        { id: addedId, error: "You have reached the maximum number of Secrets Manager seats." },
        { id: skippedId, error: "You have reached the maximum number of Secrets Manager seats." },
      ]);
      expect(organizationMetadataService.refreshMetadataCache).not.toHaveBeenCalled();
    });

    it("is processing only while the request runs", async () => {
      let resolve!: (rows: OrganizationUserBulkResponse[]) => void;
      membersClient[sdkMethod].mockReturnValue(new Promise((r) => (resolve = r)));

      const pending = firstValueFrom(run(service, [addedId]));
      await Promise.resolve();
      expect(service.isProcessing()).toBe(true);

      resolve([memberOutcome(addedId)]);
      await pending;
      expect(service.isProcessing()).toBe(false);
    });
  });

  describe("confirmUser", () => {
    const publicKey = new Uint8Array([1, 2, 3, 4, 5]);

    it("should confirm user", async () => {
      organizationUserService.confirmUser.mockReturnValue(of(undefined));

      const result = await service.confirmUser(mockOrgUser, publicKey, mockOrganization);

      expect(result).toEqual({ success: true });
      expect(organizationUserService.confirmUser).toHaveBeenCalledWith(
        mockOrganization,
        mockOrgUser.id,
        publicKey,
      );
      expect(organizationUserApiService.postOrganizationUserConfirm).not.toHaveBeenCalled();
    });

    it("should handle confirm errors", async () => {
      const errorMessage = "Confirm failed";
      organizationUserService.confirmUser.mockImplementation(() => {
        throw new Error(errorMessage);
      });

      const result = await service.confirmUser(mockOrgUser, publicKey, mockOrganization);

      expect(result.success).toBe(false);
      expect(result.error).toContain(errorMessage);
    });
  });

  describe("bulkReinvite", () => {
    const memberIds = (count: number) => Array.from({ length: count }, () => newGuid());
    const asUsers = (ids: string[]) => ids.map((id) => ({ id }) as OrganizationUserView);
    const allSent = (ids: string[]) => ids.map((id) => memberOutcome(id));

    beforeEach(() => {
      memberDialogManager.openBulkProgressDialog.mockReturnValue({ closed: of(undefined) } as any);
      memberDialogManager.openBulkReinviteFailureDialog.mockReturnValue(of([]));
    });

    it("should process users in a single batch when count equals REQUESTS_PER_BATCH", async () => {
      const ids = memberIds(REQUESTS_PER_BATCH);
      membersClient.bulk_reinvite.mockResolvedValue(allSent(ids));

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      expect(result.successful).toHaveLength(REQUESTS_PER_BATCH);
      expect(result.failed).toHaveLength(0);
      expect(membersClient.bulk_reinvite).toHaveBeenCalledTimes(1);
      expect(membersClient.bulk_reinvite).toHaveBeenCalledWith(organizationId, ids);
    });

    it("should process users in multiple batches when count exceeds REQUESTS_PER_BATCH", async () => {
      const ids = memberIds(REQUESTS_PER_BATCH + 100);
      const firstBatch = ids.slice(0, REQUESTS_PER_BATCH);
      const secondBatch = ids.slice(REQUESTS_PER_BATCH);
      membersClient.bulk_reinvite
        .mockResolvedValueOnce(allSent(firstBatch))
        .mockResolvedValueOnce(allSent(secondBatch));

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      expect(result.successful).toHaveLength(ids.length);
      expect(result.failed).toHaveLength(0);
      expect(membersClient.bulk_reinvite).toHaveBeenCalledTimes(2);
      expect(membersClient.bulk_reinvite).toHaveBeenNthCalledWith(1, organizationId, firstBatch);
      expect(membersClient.bulk_reinvite).toHaveBeenNthCalledWith(2, organizationId, secondBatch);
    });

    it("should aggregate results across multiple successful batches", async () => {
      const ids = memberIds(REQUESTS_PER_BATCH + 50);
      const firstBatch = allSent(ids.slice(0, REQUESTS_PER_BATCH));
      const secondBatch = allSent(ids.slice(REQUESTS_PER_BATCH));
      membersClient.bulk_reinvite
        .mockResolvedValueOnce(firstBatch)
        .mockResolvedValueOnce(secondBatch);

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      expect(result.successful).toEqual([...firstBatch, ...secondBatch]);
      expect(result.failed).toHaveLength(0);
    });

    it("should handle mixed individual errors across multiple batches", async () => {
      const ids = memberIds(REQUESTS_PER_BATCH + 4);
      const firstBatch = ids
        .slice(0, REQUESTS_PER_BATCH)
        .map((id, index) =>
          memberOutcome(id, index % 10 === 0 ? "Rate limit exceeded" : undefined),
        );
      const secondBatch = [
        memberOutcome(ids[REQUESTS_PER_BATCH]),
        memberOutcome(ids[REQUESTS_PER_BATCH + 1], "Invalid email"),
        memberOutcome(ids[REQUESTS_PER_BATCH + 2]),
        memberOutcome(ids[REQUESTS_PER_BATCH + 3], "User suspended"),
      ];
      membersClient.bulk_reinvite
        .mockResolvedValueOnce(firstBatch)
        .mockResolvedValueOnce(secondBatch);

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      // Every 10th index of the first batch fails, plus the two explicit failures in the second.
      const expectedFailures = Math.floor((REQUESTS_PER_BATCH - 1) / 10) + 1 + 2;
      expect(result.successful).toHaveLength(ids.length - expectedFailures);
      expect(result.failed).toHaveLength(expectedFailures);
      expect(result.failed.some((f) => f.error === "Rate limit exceeded")).toBe(true);
      expect(result.failed.some((f) => f.error === "Invalid email")).toBe(true);
      expect(result.failed.some((f) => f.error === "User suspended")).toBe(true);
    });

    it("should aggregate all failures when all batches fail", async () => {
      const ids = memberIds(REQUESTS_PER_BATCH + 100);
      const errorMessage = "All batches failed";
      membersClient.bulk_reinvite.mockRejectedValue(new Error(errorMessage));

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      expect(result.successful).toHaveLength(0);
      expect(result.failed).toHaveLength(ids.length);
      expect(result.failed.every((f) => f.error === errorMessage)).toBe(true);
      expect(membersClient.bulk_reinvite).toHaveBeenCalledTimes(2);
    });

    it("should surface the server message when the SDK rejects a batch", async () => {
      const ids = memberIds(2);
      membersClient.bulk_reinvite.mockRejectedValue(sdkRequestFailure("User invalid."));

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      expect(result.failed.map((f) => f.error)).toEqual(["User invalid.", "User invalid."]);
    });

    it("should handle an empty batch response", async () => {
      const ids = memberIds(REQUESTS_PER_BATCH + 50);
      membersClient.bulk_reinvite
        .mockResolvedValueOnce(allSent(ids.slice(0, REQUESTS_PER_BATCH)))
        .mockResolvedValueOnce([]);

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      expect(result.successful).toHaveLength(REQUESTS_PER_BATCH);
      expect(result.failed).toHaveLength(0);
    });

    it("should process batches sequentially in order", async () => {
      const ids = memberIds(REQUESTS_PER_BATCH * 2);
      const callOrder: number[] = [];
      membersClient.bulk_reinvite.mockImplementation(async (_orgId, batchIds: string[]) => {
        callOrder.push(batchIds.includes(ids[0]) ? 1 : 2);
        return allSent(batchIds);
      });

      await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      expect(callOrder).toEqual([1, 2]);
      expect(membersClient.bulk_reinvite).toHaveBeenCalledTimes(2);
    });

    it("should open progress dialog when user count exceeds REQUESTS_PER_BATCH", async () => {
      const ids = memberIds(REQUESTS_PER_BATCH + 100);
      membersClient.bulk_reinvite
        .mockResolvedValueOnce(allSent(ids.slice(0, REQUESTS_PER_BATCH)))
        .mockResolvedValueOnce(allSent(ids.slice(REQUESTS_PER_BATCH)));

      await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      expect(memberDialogManager.openBulkReinviteFailureDialog).not.toHaveBeenCalled();
      expect(memberDialogManager.openBulkProgressDialog).toHaveBeenCalledWith(
        expect.anything(),
        ids.length,
      );
    });

    it("should not open progress dialog when user count is or below REQUESTS_PER_BATCH", async () => {
      const ids = memberIds(REQUESTS_PER_BATCH);
      membersClient.bulk_reinvite.mockResolvedValue(allSent(ids));

      await firstValueFrom(service.bulkReinvite(mockOrganization, asUsers(ids)));

      expect(memberDialogManager.openBulkReinviteFailureDialog).not.toHaveBeenCalled();
      expect(memberDialogManager.openBulkProgressDialog).not.toHaveBeenCalled();
    });

    it("should open failure dialog when there are failures", async () => {
      const ids = memberIds(10);
      const users = asUsers(ids);
      membersClient.bulk_reinvite.mockResolvedValue(ids.map((id) => memberOutcome(id, "error")));

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, users));

      expect(memberDialogManager.openBulkReinviteFailureDialog).toHaveBeenCalledWith(
        mockOrganization,
        users,
        result,
      );
      expect(result.failed.length).toBeGreaterThan(0);
    });

    it("should count a resent invite as sent once it succeeds, so the toast reports every invite that went out", async () => {
      const [firstId, secondId, thirdId] = memberIds(3);
      const users = asUsers([firstId, secondId, thirdId]);
      membersClient.bulk_reinvite
        .mockResolvedValueOnce([
          memberOutcome(firstId),
          memberOutcome(secondId, "Rate limit exceeded"),
          memberOutcome(thirdId, "Rate limit exceeded"),
        ])
        .mockResolvedValueOnce(allSent([secondId, thirdId]));

      const resendUsers = users.filter((u) => u.id === secondId || u.id === thirdId);
      memberDialogManager.openBulkReinviteFailureDialog.mockReturnValueOnce(of(resendUsers));

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, users));

      expect(result.successful.map((u) => u.id)).toEqual([firstId, secondId, thirdId]);
      expect(result.failed).toHaveLength(0);
      expect(membersClient.bulk_reinvite).toHaveBeenNthCalledWith(2, organizationId, [
        secondId,
        thirdId,
      ]);
    });

    it("should not count a resent invite as sent if it fails again, so the toast does not overstate how many invites went out", async () => {
      const [firstId, secondId] = memberIds(2);
      const users = asUsers([firstId, secondId]);
      membersClient.bulk_reinvite
        .mockResolvedValueOnce([
          memberOutcome(firstId),
          memberOutcome(secondId, "Rate limit exceeded"),
        ])
        .mockResolvedValueOnce([memberOutcome(secondId, "Invalid email")]);

      const resendUsers = users.filter((u) => u.id === secondId);
      memberDialogManager.openBulkReinviteFailureDialog.mockReturnValueOnce(of(resendUsers));

      const result = await firstValueFrom(service.bulkReinvite(mockOrganization, users));

      expect(result.successful.map((u) => u.id)).toEqual([firstId]);
      expect(result.failed).toEqual([{ id: secondId, error: "Invalid email" }]);
    });

    describe("without the retry dialog", () => {
      it("should return the failures without offering a retry", async () => {
        const ids = memberIds(3);
        membersClient.bulk_reinvite.mockResolvedValue([
          memberOutcome(ids[0]),
          memberOutcome(ids[1], "Already accepted"),
          memberOutcome(ids[2]),
        ]);

        const result = await firstValueFrom(
          service.bulkReinvite(mockOrganization, asUsers(ids), { offerRetry: false }),
        );

        expect(memberDialogManager.openBulkReinviteFailureDialog).not.toHaveBeenCalled();
        expect(result.successful.map((r) => r.id)).toEqual([ids[0], ids[2]]);
        expect(result.failed).toEqual([{ id: ids[1], error: "Already accepted" }]);
      });

      it("should fail only the members of a batch that fails as a whole and still send the rest", async () => {
        const ids = memberIds(REQUESTS_PER_BATCH * 2 + 10);
        const firstBatch = ids.slice(0, REQUESTS_PER_BATCH);
        const secondBatch = ids.slice(REQUESTS_PER_BATCH, REQUESTS_PER_BATCH * 2);
        const thirdBatch = ids.slice(REQUESTS_PER_BATCH * 2);
        membersClient.bulk_reinvite
          .mockResolvedValueOnce(allSent(firstBatch))
          .mockRejectedValueOnce(new Error("Email send failure"))
          .mockResolvedValueOnce(allSent(thirdBatch));

        const result = await firstValueFrom(
          service.bulkReinvite(mockOrganization, asUsers(ids), { offerRetry: false }),
        );

        expect(membersClient.bulk_reinvite).toHaveBeenCalledTimes(3);
        expect(result.successful.map((r) => r.id)).toEqual([...firstBatch, ...thirdBatch]);
        expect(result.failed).toEqual(
          secondBatch.map((id) => ({ id, error: "Email send failure" })),
        );
        expect(memberDialogManager.openBulkReinviteFailureDialog).not.toHaveBeenCalled();
      });
    });
  });

  describe("bulkRestore", () => {
    const restoredId = newGuid();
    const skippedId = newGuid();

    it("should restore the members and split the response by outcome", async () => {
      organizationUserService.bulkRestoreUsers.mockReturnValue(
        of({
          data: [
            { id: restoredId, error: "" },
            { id: skippedId, error: "Single organization policy" },
          ],
        } as any),
      );

      const result = await firstValueFrom(
        service.bulkRestore(mockOrganization, [restoredId, skippedId]),
      );

      expect(organizationUserService.bulkRestoreUsers).toHaveBeenCalledWith(mockOrganization, [
        restoredId,
        skippedId,
      ]);
      expect(result.successful.map((r) => r.id)).toEqual([restoredId]);
      expect(result.failed).toEqual([{ id: skippedId, error: "Single organization policy" }]);
      expect(organizationMetadataService.refreshMetadataCache).toHaveBeenCalled();
    });

    it("should not refresh the metadata cache when no member was restored", async () => {
      organizationUserService.bulkRestoreUsers.mockReturnValue(
        of({ data: [{ id: skippedId, error: "Single organization policy" }] } as any),
      );

      await firstValueFrom(service.bulkRestore(mockOrganization, [skippedId]));

      expect(organizationMetadataService.refreshMetadataCache).not.toHaveBeenCalled();
    });

    it("should fail every member with the message when the request is rejected", async () => {
      organizationUserService.bulkRestoreUsers.mockReturnValue(
        throwError(() => new ErrorResponse({ message: "Seat limit has been reached." }, 400)),
      );

      const result = await firstValueFrom(
        service.bulkRestore(mockOrganization, [restoredId, skippedId]),
      );

      expect(result.successful).toHaveLength(0);
      expect(result.failed).toEqual([
        { id: restoredId, error: "Seat limit has been reached." },
        { id: skippedId, error: "Seat limit has been reached." },
      ]);
    });
  });

  describe.each([
    ["bulkRevoke", "revokeManyOrganizationUsers"],
    ["bulkRemove", "removeManyOrganizationUsers"],
    ["bulkDelete", "deleteManyOrganizationUsers"],
  ] as const)("%s", (method, apiMethod) => {
    const adminUserId = newGuid();
    const organization = () => ({ ...mockOrganization, userId: adminUserId }) as Organization;
    const orgUser = (userId = newGuid()) =>
      Object.assign(Object.create(OrganizationUserView.prototype), {
        id: newGuid(),
        userId,
      }) as OrganizationUserView;

    it("sends every member except the admin and splits the response by outcome", async () => {
      const self = orgUser(adminUserId);
      const done = orgUser();
      const skipped = orgUser();
      organizationUserApiService[apiMethod].mockResolvedValue({
        data: [
          { id: done.id, error: "" },
          { id: skipped.id, error: "Cannot act on an Owner" },
        ],
      } as any);

      const result = await firstValueFrom(service[method](organization(), [self, done, skipped]));

      expect(organizationUserApiService[apiMethod]).toHaveBeenCalledWith(organizationId, [
        done.id,
        skipped.id,
      ]);
      expect(result.successful.map((r) => r.id)).toEqual([done.id]);
      expect(result.failed).toEqual([{ id: skipped.id, error: "Cannot act on an Owner" }]);
      expect(organizationMetadataService.refreshMetadataCache).toHaveBeenCalled();
    });

    it("doesn't refresh the metadata cache when no member succeeded", async () => {
      const skipped = orgUser();
      organizationUserApiService[apiMethod].mockResolvedValue({
        data: [{ id: skipped.id, error: "Cannot act on an Owner" }],
      } as any);

      await firstValueFrom(service[method](organization(), [skipped]));

      expect(organizationMetadataService.refreshMetadataCache).not.toHaveBeenCalled();
    });

    it("fails every member sent with the message when the request is rejected", async () => {
      const self = orgUser(adminUserId);
      const owner = orgUser();
      const other = orgUser();
      const message = "Organization must have at least one confirmed owner.";
      organizationUserApiService[apiMethod].mockRejectedValue(new ErrorResponse({ message }, 400));

      const result = await firstValueFrom(service[method](organization(), [self, owner, other]));

      expect(result.successful).toHaveLength(0);
      expect(result.failed).toEqual([
        { id: owner.id, error: message },
        { id: other.id, error: message },
      ]);
    });

    it("tracks processing until the request settles", async () => {
      let resolve!: (value: any) => void;
      organizationUserApiService[apiMethod].mockReturnValue(new Promise((r) => (resolve = r)));

      const pending = firstValueFrom(service[method](organization(), [orgUser()]));
      expect(service.isProcessing()).toBe(true);

      resolve({ data: [] });
      await pending;
      expect(service.isProcessing()).toBe(false);
    });
  });

  describe("getConfirmKeys", () => {
    const keyBytes = (seed: number) => new Uint8Array([seed, seed + 1, seed + 2]);
    const b64 = (bytes: Uint8Array) => Utils.fromBufferToB64(bytes);
    const orgUser = (id: string, userId: string) => ({ id, userId }) as OrganizationUserView;

    const withKeyMember = orgUser(newGuid(), newGuid());
    const noRowMember = orgUser(newGuid(), newGuid());
    const nullKeyMember = orgUser(newGuid(), newGuid());
    const badKeyMember = orgUser(newGuid(), newGuid());

    beforeEach(() => {
      legacyCompatKeyService.getFingerprint.mockImplementation(async (userId) => {
        if (userId === badKeyMember.userId) {
          throw new Error("Can't parse key");
        }
        return ["alpha", "bravo", userId];
      });
    });

    it("pairs each usable key with the fingerprint made from the same bytes", async () => {
      const bytes = keyBytes(1);
      organizationUserApiService.postOrganizationUsersPublicKey.mockResolvedValue({
        data: [{ id: withKeyMember.id, userId: withKeyMember.userId, key: b64(bytes) }],
      } as any);

      const result = await firstValueFrom(
        service.getConfirmKeys(mockOrganization, [withKeyMember]),
      );

      expect(organizationUserApiService.postOrganizationUsersPublicKey).toHaveBeenCalledWith(
        organizationId,
        [withKeyMember.id],
        activeUserId,
      );
      expect(result.withoutKey).toEqual([]);
      expect(result.withKey).toEqual([
        {
          id: withKeyMember.id,
          userId: withKeyMember.userId,
          publicKey: bytes,
          fingerprint: `alpha-bravo-${withKeyMember.userId}`,
        },
      ]);
      expect(legacyCompatKeyService.getFingerprint).toHaveBeenCalledWith(
        withKeyMember.userId,
        result.withKey[0].publicKey,
      );
    });

    it("leaves out members with no row, a null key, or a key that can't be parsed", async () => {
      organizationUserApiService.postOrganizationUsersPublicKey.mockResolvedValue({
        data: [
          { id: withKeyMember.id, userId: withKeyMember.userId, key: b64(keyBytes(1)) },
          { id: nullKeyMember.id, userId: nullKeyMember.userId, key: null },
          { id: badKeyMember.id, userId: badKeyMember.userId, key: b64(keyBytes(9)) },
        ],
      } as any);

      const result = await firstValueFrom(
        service.getConfirmKeys(mockOrganization, [
          withKeyMember,
          noRowMember,
          nullKeyMember,
          badKeyMember,
        ]),
      );

      expect(result.withKey.map((entry) => entry.id)).toEqual([withKeyMember.id]);
      expect(result.withoutKey).toEqual([
        { id: noRowMember.id, error: "noPublicKeyAvailable" },
        { id: nullKeyMember.id, error: "noPublicKeyAvailable" },
        { id: badKeyMember.id, error: "noPublicKeyAvailable" },
      ]);
    });

    it("fails every member with the message when the keys can't be fetched", async () => {
      organizationUserApiService.postOrganizationUsersPublicKey.mockRejectedValue(
        new ErrorResponse({ message: "Not allowed." }, 400),
      );

      const result = await firstValueFrom(
        service.getConfirmKeys(mockOrganization, [withKeyMember, noRowMember]),
      );

      expect(result.withKey).toEqual([]);
      expect(result.withoutKey).toEqual([
        { id: withKeyMember.id, error: "Not allowed." },
        { id: noRowMember.id, error: "Not allowed." },
      ]);
    });

    it("tracks processing while it runs", async () => {
      let processingDuringFetch = false;
      organizationUserApiService.postOrganizationUsersPublicKey.mockImplementation(async () => {
        processingDuringFetch = service.isProcessing();
        return { data: [] } as any;
      });

      await firstValueFrom(service.getConfirmKeys(mockOrganization, [withKeyMember]));

      expect(processingDuringFetch).toBe(true);
      expect(service.isProcessing()).toBe(false);
    });
  });

  describe("bulkConfirm", () => {
    const orgKey = { orgKey: true } as unknown as OrgKey;
    const first: ConfirmKey = {
      id: newGuid(),
      userId: newGuid(),
      publicKey: new Uint8Array([1, 2, 3]),
      fingerprint: "a-b-c",
    };
    const second: ConfirmKey = {
      id: newGuid(),
      userId: newGuid(),
      publicKey: new Uint8Array([4, 5, 6]),
      fingerprint: "d-e-f",
    };

    beforeEach(() => {
      keyService.orgKeys$.mockReturnValue(of({ [organizationId]: orgKey } as any));
      encryptService.encapsulateKeyUnsigned.mockImplementation(
        async (_key, publicKey) => ({ encryptedString: `wrapped-${publicKey[0]}` }) as any,
      );
    });

    it("wraps the org key with each member's verified key and sends one request", async () => {
      organizationUserService.bulkConfirmUsers.mockReturnValue(
        of({
          data: [
            { id: first.id, error: "" },
            { id: second.id, error: "Already confirmed" },
          ],
        } as any),
      );

      const result = await firstValueFrom(service.bulkConfirm(mockOrganization, [first, second]));

      expect(keyService.orgKeys$).toHaveBeenCalledWith(activeUserId);
      expect(encryptService.encapsulateKeyUnsigned).toHaveBeenCalledWith(
        orgKey,
        first.publicKey,
        UnsignedSharedKeyNamespace.OrganizationKey,
      );
      expect(encryptService.encapsulateKeyUnsigned).toHaveBeenCalledWith(
        orgKey,
        second.publicKey,
        UnsignedSharedKeyNamespace.OrganizationKey,
      );
      expect(organizationUserService.bulkConfirmUsers).toHaveBeenCalledTimes(1);
      expect(organizationUserService.bulkConfirmUsers).toHaveBeenCalledWith(mockOrganization, [
        { id: first.id, key: "wrapped-1" },
        { id: second.id, key: "wrapped-4" },
      ]);
      expect(result.successful.map((row) => row.id)).toEqual([first.id]);
      expect(result.failed).toEqual([{ id: second.id, error: "Already confirmed" }]);
    });

    it("sends nothing and fails every member when the org key is missing", async () => {
      keyService.orgKeys$.mockReturnValue(of({} as any));

      const result = await firstValueFrom(service.bulkConfirm(mockOrganization, [first, second]));

      expect(organizationUserService.bulkConfirmUsers).not.toHaveBeenCalled();
      expect(result.successful).toEqual([]);
      expect(result.failed).toEqual([
        { id: first.id, error: "unexpectedError" },
        { id: second.id, error: "unexpectedError" },
      ]);
    });

    it("sends nothing and fails every member when any wrap fails", async () => {
      encryptService.encapsulateKeyUnsigned.mockImplementation(async (_key, publicKey) => {
        if (publicKey === second.publicKey) {
          throw new Error("Bad key");
        }
        return { encryptedString: "wrapped" } as any;
      });

      const result = await firstValueFrom(service.bulkConfirm(mockOrganization, [first, second]));

      expect(organizationUserService.bulkConfirmUsers).not.toHaveBeenCalled();
      expect(result.failed.map((row) => row.id)).toEqual([first.id, second.id]);
    });

    it("fails every member with the message when the request is rejected", async () => {
      organizationUserService.bulkConfirmUsers.mockReturnValue(
        throwError(() => new ErrorResponse({ message: "Server said no." }, 400)),
      );

      const result = await firstValueFrom(service.bulkConfirm(mockOrganization, [first]));

      expect(result.failed).toEqual([{ id: first.id, error: "Server said no." }]);
      expect(service.isProcessing()).toBe(false);
    });

    it("sends nothing when there's no one to confirm", async () => {
      const result = await firstValueFrom(service.bulkConfirm(mockOrganization, []));

      expect(organizationUserService.bulkConfirmUsers).not.toHaveBeenCalled();
      expect(result).toEqual(new BulkActionResult());
    });
  });

  describe("withdrawFromAccountRecovery", () => {
    it("clears the organization's recovery key through the SDK", async () => {
      accountRecoveryMemberClient.withdraw_from_account_recovery.mockResolvedValue(undefined);

      const result = await service.withdrawFromAccountRecovery(organizationId);

      expect(result).toEqual({ success: true });
      expect(accountRecoveryMemberClient.withdraw_from_account_recovery).toHaveBeenCalledWith(
        organizationId,
      );
    });

    it("releases the SDK client afterwards", async () => {
      accountRecoveryMemberClient.withdraw_from_account_recovery.mockResolvedValue(undefined);

      await service.withdrawFromAccountRecovery(organizationId);

      expect(disposeClient).toHaveBeenCalled();
    });

    it("reports the server's message when the withdrawal is rejected", async () => {
      accountRecoveryMemberClient.withdraw_from_account_recovery.mockRejectedValue(
        sdkRequestFailure("Organization not found."),
      );

      const result = await service.withdrawFromAccountRecovery(organizationId);

      expect(result).toEqual({ success: false, error: "Organization not found." });
    });
  });

  describe("getAccountRecoveryFingerprint", () => {
    it("returns the phrase the SDK derived for the organization", async () => {
      accountRecoveryMemberClient.get_organization_public_key_fingerprint.mockResolvedValue(
        "sticky-kettle-mural",
      );

      const result = await service.getAccountRecoveryFingerprint(organizationId);

      expect(result).toBe("sticky-kettle-mural");
      expect(
        accountRecoveryMemberClient.get_organization_public_key_fingerprint,
      ).toHaveBeenCalledWith(organizationId);
    });

    it("releases the SDK client afterwards", async () => {
      accountRecoveryMemberClient.get_organization_public_key_fingerprint.mockResolvedValue(
        "a-b-c",
      );

      await service.getAccountRecoveryFingerprint(organizationId);

      expect(disposeClient).toHaveBeenCalled();
    });

    it("propagates a failure rather than returning an empty phrase", async () => {
      accountRecoveryMemberClient.get_organization_public_key_fingerprint.mockRejectedValue(
        new Error("no public key"),
      );

      await expect(service.getAccountRecoveryFingerprint(organizationId)).rejects.toThrow(
        "no public key",
      );
    });
  });

  describe("enrollInAccountRecovery", () => {
    it("passes the confirmed phrase to the SDK as the manually trusted fingerprint", async () => {
      accountRecoveryMemberClient.enroll_in_account_recovery.mockResolvedValue(undefined);

      const result = await service.enrollInAccountRecovery(
        organizationId,
        { masterPassword: "pw" },
        "sticky-kettle-mural",
      );

      expect(result).toEqual({ success: true });
      expect(accountRecoveryMemberClient.enroll_in_account_recovery).toHaveBeenCalledWith(
        organizationId,
        { masterPassword: "pw" },
        { manuallyTrustedFingerprint: { fingerprintPhrase: "sticky-kettle-mural" } },
      );
    });

    it("sends a one-time code through unchanged", async () => {
      accountRecoveryMemberClient.enroll_in_account_recovery.mockResolvedValue(undefined);

      await service.enrollInAccountRecovery(organizationId, { otp: "123456" }, "a-b-c");

      expect(accountRecoveryMemberClient.enroll_in_account_recovery).toHaveBeenCalledWith(
        organizationId,
        { otp: "123456" },
        { manuallyTrustedFingerprint: { fingerprintPhrase: "a-b-c" } },
      );
    });

    it("reports a rejected enrollment as a failure result rather than throwing", async () => {
      accountRecoveryMemberClient.enroll_in_account_recovery.mockRejectedValue(
        new Error('error in response: status code 400: {"message":"Fingerprint mismatch"}'),
      );

      const result = await service.enrollInAccountRecovery(
        organizationId,
        { masterPassword: "pw" },
        "a-b-c",
      );

      expect(result).toEqual({ success: false, error: "Fingerprint mismatch" });
    });

    it("releases the SDK client after enrolling", async () => {
      accountRecoveryMemberClient.enroll_in_account_recovery.mockResolvedValue(undefined);

      await service.enrollInAccountRecovery(organizationId, { masterPassword: "pw" }, "a-b-c");

      expect(disposeClient).toHaveBeenCalled();
    });
  });

  describe("recoverAccount", () => {
    const action = {
      type: "resetMasterPasswordAndTwoFactor" as const,
      newMasterPassword: "new-master-password",
      email: "member@example.com",
    };

    it("passes the organization, member and action to the SDK", async () => {
      accountRecoveryAdministratorClient.recover_account.mockResolvedValue(undefined);

      const result = await service.recoverAccount(organizationId, userIdToManage, action);

      expect(result).toEqual({ success: true });
      expect(accountRecoveryAdministratorClient.recover_account).toHaveBeenCalledWith(
        organizationId,
        userIdToManage,
        action,
      );
      expect(sdkService.userClient$).toHaveBeenCalledWith(activeUserId);
    });

    it("reports a rejected recovery as a failure result rather than throwing", async () => {
      accountRecoveryAdministratorClient.recover_account.mockRejectedValue(
        sdkRequestFailure("Organization user is not enrolled in account recovery."),
      );

      const result = await service.recoverAccount(organizationId, userIdToManage, {
        type: "resetTwoFactor",
      });

      expect(result).toEqual({
        success: false,
        error: "Organization user is not enrolled in account recovery.",
      });
    });

    it("releases the SDK client after recovering", async () => {
      accountRecoveryAdministratorClient.recover_account.mockResolvedValue(undefined);

      await service.recoverAccount(organizationId, userIdToManage, { type: "resetTwoFactor" });

      expect(disposeClient).toHaveBeenCalled();
    });
  });

  describe("allowResetPassword", () => {
    const resetPasswordEnabled = true;

    it("should allow reset password for Owner over User", () => {
      const result = service.allowResetPassword(
        mockOrgUser,
        mockOrganization,
        resetPasswordEnabled,
      );

      expect(result).toBe(true);
    });

    it("should allow reset password for Admin over User", () => {
      const adminOrg = { ...mockOrganization, type: OrganizationUserType.Admin } as Organization;

      const result = service.allowResetPassword(mockOrgUser, adminOrg, resetPasswordEnabled);

      expect(result).toBe(true);
    });

    it("should not allow reset password for Admin over Owner", () => {
      const adminOrg = { ...mockOrganization, type: OrganizationUserType.Admin } as Organization;
      const ownerUser = {
        ...mockOrgUser,
        type: OrganizationUserType.Owner,
      } as OrganizationUserView;

      const result = service.allowResetPassword(ownerUser, adminOrg, resetPasswordEnabled);

      expect(result).toBe(false);
    });

    it("should allow reset password for Custom over User", () => {
      const customOrg = { ...mockOrganization, type: OrganizationUserType.Custom } as Organization;

      const result = service.allowResetPassword(mockOrgUser, customOrg, resetPasswordEnabled);

      expect(result).toBe(true);
    });

    it("should not allow reset password for Custom over Admin", () => {
      const customOrg = { ...mockOrganization, type: OrganizationUserType.Custom } as Organization;
      const adminUser = {
        ...mockOrgUser,
        type: OrganizationUserType.Admin,
      } as OrganizationUserView;

      const result = service.allowResetPassword(adminUser, customOrg, resetPasswordEnabled);

      expect(result).toBe(false);
    });

    it("should not allow reset password for Custom over Owner", () => {
      const customOrg = { ...mockOrganization, type: OrganizationUserType.Custom } as Organization;
      const ownerUser = {
        ...mockOrgUser,
        type: OrganizationUserType.Owner,
      } as OrganizationUserView;

      const result = service.allowResetPassword(ownerUser, customOrg, resetPasswordEnabled);

      expect(result).toBe(false);
    });

    it("should not allow reset password when organization cannot manage users password", () => {
      const org = { ...mockOrganization, canManageUsersPassword: false } as Organization;

      const result = service.allowResetPassword(mockOrgUser, org, resetPasswordEnabled);

      expect(result).toBe(false);
    });

    it("should not allow reset password when organization does not use reset password", () => {
      const org = { ...mockOrganization, useResetPassword: false } as Organization;

      const result = service.allowResetPassword(mockOrgUser, org, resetPasswordEnabled);

      expect(result).toBe(false);
    });

    it("should not allow reset password when user is not enrolled in reset password", () => {
      const user = { ...mockOrgUser, resetPasswordEnrolled: false } as OrganizationUserView;

      const result = service.allowResetPassword(user, mockOrganization, resetPasswordEnabled);

      expect(result).toBe(false);
    });

    it("should allow reset password when user status is revoked", () => {
      const user = {
        ...mockOrgUser,
        status: OrganizationUserStatusType.Revoked,
      } as OrganizationUserView;

      const result = service.allowResetPassword(user, mockOrganization, resetPasswordEnabled);

      expect(result).toBe(true);
    });

    it("should allow reset password when user status is accepted", () => {
      const user = {
        ...mockOrgUser,
        status: OrganizationUserStatusType.Accepted,
      } as OrganizationUserView;

      const result = service.allowResetPassword(user, mockOrganization, resetPasswordEnabled);

      expect(result).toBe(true);
    });

    it("should not allow reset password when user status is invited", () => {
      const user = {
        ...mockOrgUser,
        status: OrganizationUserStatusType.Invited,
      } as OrganizationUserView;

      const result = service.allowResetPassword(user, mockOrganization, resetPasswordEnabled);

      expect(result).toBe(false);
    });
  });

  describe("isProcessing signal", () => {
    it("should be false initially", () => {
      expect(service.isProcessing()).toBe(false);
    });

    it("should be false after operation completes successfully", async () => {
      organizationUserApiService.removeOrganizationUser.mockResolvedValue(undefined);

      await service.removeUser(mockOrganization, userIdToManage);

      expect(service.isProcessing()).toBe(false);
    });

    it("should be false after operation fails", async () => {
      organizationUserApiService.removeOrganizationUser.mockRejectedValue(new Error("Failed"));

      await service.removeUser(mockOrganization, userIdToManage);

      expect(service.isProcessing()).toBe(false);
    });
  });
});
