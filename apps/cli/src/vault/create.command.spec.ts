// @ts-strict-ignore
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderApiServiceAbstraction } from "@bitwarden/common/vault/abstractions/folder/folder-api.service.abstraction";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType } from "@bitwarden/common/vault/enums";
import { SshKeyImporter } from "@bitwarden/common/vault/services/ssh-key-importer";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService } from "@bitwarden/legacy-crypto";
import * as sdkInternal from "@bitwarden/sdk-internal";
import { UserId } from "@bitwarden/user-core";

import { OrganizationCollectionRequest } from "../admin-console/models/request/organization-collection.request";

import { CreateCommand } from "./create.command";
import { CliRestrictedItemTypesService } from "./services/cli-restricted-item-types.service";

jest.mock("@bitwarden/sdk-internal");

describe("CreateCommand", () => {
  const cipherService = mock<CipherService>();
  const folderService = mock<FolderService>();
  const keyService = mock<KeyService>();
  const encryptService = mock<EncryptService>();
  const apiService = mock<ApiService>();
  const folderApiService = mock<FolderApiServiceAbstraction>();
  const accountProfileService = mock<BillingAccountProfileStateService>();
  const organizationService = mock<OrganizationService>();
  const accountService = mock<AccountService>();
  const cliRestrictedItemTypesService = mock<CliRestrictedItemTypesService>();
  const configService = mock<ConfigService>();

  const userId = "user-id" as UserId;
  const validOrgId = "11111111-1111-1111-1111-111111111111" as OrganizationId;
  const orgUserId = "org-user-id";
  const mockOrgKey = { key: "mock-org-key" } as any;
  const mockEncString = { encryptedString: "encrypted-name" } as any;

  const activeAccount = {
    id: userId,
    ...mockAccountInfoWith({ email: "user@example.com", name: "Test User" }),
  };

  let command: CreateCommand;

  const makeRequest = (overrides: Partial<OrganizationCollectionRequest> = {}) => {
    const req = new OrganizationCollectionRequest();
    req.organizationId = validOrgId;
    req.name = "My Collection";
    req.externalId = "";
    req.groups = [];
    req.users = [];
    return Object.assign(req, overrides);
  };

  const makeOptions = (overrides: Record<string, unknown> = {}) => ({
    itemId: null as string,
    organizationId: validOrgId as string,
    file: null as string,
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();

    accountService.activeAccount$ = of(activeAccount as any);
    organizationService.organizations$.mockReturnValue(
      of([{ id: validOrgId, organizationUserId: orgUserId }] as any),
    );
    keyService.orgKeys$.mockReturnValue(of({ [validOrgId]: mockOrgKey } as any));
    encryptService.encryptString.mockResolvedValue(mockEncString);
    apiService.postCollection.mockResolvedValue({
      id: "new-collection-id",
      groups: [],
      users: [],
    } as any);

    command = new CreateCommand(
      cipherService,
      folderService,
      keyService,
      encryptService,
      apiService,
      folderApiService,
      accountProfileService,
      organizationService,
      accountService,
      cliRestrictedItemTypesService,
      configService,
      new SshKeyImporter(configService),
    );
  });

  it("returns the org-shared-folder object for a created organization collection", async () => {
    const result = await command["createOrganizationCollection"](makeRequest(), makeOptions());
    expect(result.success).toBe(true);
    expect((result.data as any).object).toBe("org-shared-folder");
  });

  describe("createOrganizationCollection", () => {
    it("falls back to the request's organizationId when the option is missing", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest(),
        makeOptions({ organizationId: null }),
      );
      expect(result.success).toBe(true);
      expect(apiService.postCollection).toHaveBeenCalledWith(validOrgId, expect.anything());
    });

    it("falls back to the request's organizationId when the option is an empty string", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest(),
        makeOptions({ organizationId: "" }),
      );
      expect(result.success).toBe(true);
    });

    it("falls back to the option's organizationId when the request does not provide one", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest({ organizationId: null }),
        makeOptions(),
      );
      expect(result.success).toBe(true);
      expect(apiService.postCollection).toHaveBeenCalledWith(validOrgId, expect.anything());
    });

    it("returns bad request when organizationId is missing from both the option and the request", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest({ organizationId: null }),
        makeOptions({ organizationId: null }),
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain("An organization id is required");
    });

    it("returns bad request when organizationId is not a valid GUID", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest(),
        makeOptions({ organizationId: "not-a-guid" }),
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain("is not a GUID");
    });

    it("returns bad request when organizationId option does not match request", async () => {
      const otherOrgId = "22222222-2222-2222-2222-222222222222" as OrganizationId;
      const result = await command["createOrganizationCollection"](
        makeRequest({ organizationId: otherOrgId }),
        makeOptions(),
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain("does not match");
    });

    it("returns bad request when collection name is empty string", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest({ name: "" }),
        makeOptions(),
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain("Collection name is required");
    });

    it("returns bad request when collection name is whitespace only", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest({ name: "   " }),
        makeOptions(),
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain("Collection name is required");
    });

    it("returns bad request when collection name is null", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest({ name: null }),
        makeOptions(),
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain("Collection name is required");
    });

    it("returns error when no org encryption key is found", async () => {
      keyService.orgKeys$.mockReturnValue(of(null));
      const result = await command["createOrganizationCollection"](makeRequest(), makeOptions());
      expect(result.success).toBe(false);
      expect(result.message).toContain("No encryption key for this organization");
    });

    it("returns bad request when no active user is found", async () => {
      accountService.activeAccount$ = of(null);
      const result = await command["createOrganizationCollection"](makeRequest(), makeOptions());
      expect(result.success).toBe(false);
      expect(result.message).toContain("Null or undefined account");
    });

    it("creates collection successfully with groups and users provided", async () => {
      const groups = [{ id: "group-1", readOnly: false, hidePasswords: false, manage: true }];
      const users = [{ id: "user-1", readOnly: false, hidePasswords: false, manage: true }];
      const result = await command["createOrganizationCollection"](
        makeRequest({ groups, users }),
        makeOptions(),
      );
      expect(result.success).toBe(true);
      expect(encryptService.encryptString).toHaveBeenCalledWith("My Collection", mockOrgKey);
      expect(apiService.postCollection).toHaveBeenCalledWith(
        validOrgId,
        expect.objectContaining({ name: mockEncString.encryptedString }),
      );
    });

    it("handles null groups by passing null to the request", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest({ groups: null }),
        makeOptions(),
      );
      expect(result.success).toBe(true);
      expect(apiService.postCollection).toHaveBeenCalled();
    });

    it("defaults users to the current org user when users is null", async () => {
      const result = await command["createOrganizationCollection"](
        makeRequest({ users: null }),
        makeOptions(),
      );
      expect(result.success).toBe(true);
      expect(apiService.postCollection).toHaveBeenCalledWith(
        validOrgId,
        expect.objectContaining({
          users: [expect.objectContaining({ id: orgUserId })],
        }),
      );
    });

    it("returns error when the API call fails", async () => {
      apiService.postCollection.mockRejectedValue(new Error("API error"));
      const result = await command["createOrganizationCollection"](makeRequest(), makeOptions());
      expect(result.success).toBe(false);
      expect(result.message).toContain("API error");
    });

    it("response groups/users reflect server values, not request values", async () => {
      const requestGroups = [
        { id: "fake-group-id", readOnly: false, hidePasswords: false, manage: true },
      ];
      apiService.postCollection.mockResolvedValue({
        id: "new-collection-id",
        groups: [],
        users: [],
      } as any);
      const result = await command["createOrganizationCollection"](
        makeRequest({ groups: requestGroups }),
        makeOptions(),
      );
      expect(result.success).toBe(true);
      const data = result.data as any;
      expect(data.groups).toEqual([]);
      expect(data.users).toEqual([]);
    });
  });

  describe("org-shared-folder alias", () => {
    const object = "org-shared-folder";

    it("falls back to the request's organizationId when the option is missing", async () => {
      const result = await command.run(
        object,
        makeRequest() as any,
        makeOptions({ organizationId: null }),
      );
      expect(result.success).toBe(true);
      expect(apiService.postCollection).toHaveBeenCalledWith(validOrgId, expect.anything());
    });

    it("falls back to the request's organizationId when the option is an empty string", async () => {
      const result = await command.run(
        object,
        makeRequest() as any,
        makeOptions({ organizationId: "" }),
      );
      expect(result.success).toBe(true);
    });

    it("falls back to the option's organizationId when the request does not provide one", async () => {
      const result = await command.run(
        object,
        makeRequest({ organizationId: null }) as any,
        makeOptions(),
      );
      expect(result.success).toBe(true);
      expect(apiService.postCollection).toHaveBeenCalledWith(validOrgId, expect.anything());
    });

    it("returns bad request when organizationId is missing from both the option and the request", async () => {
      const result = await command.run(
        object,
        makeRequest({ organizationId: null }) as any,
        makeOptions({ organizationId: null }),
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain("An organization id is required");
    });

    it("returns bad request when organizationId is not a valid GUID", async () => {
      const result = await command.run(
        object,
        makeRequest() as any,
        makeOptions({ organizationId: "not-a-guid" }),
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain("is not a GUID");
    });

    it("returns bad request when organizationId option does not match request", async () => {
      const otherOrgId = "22222222-2222-2222-2222-222222222222" as OrganizationId;
      const result = await command.run(
        object,
        makeRequest({ organizationId: otherOrgId }) as any,
        makeOptions(),
      );
      expect(result.success).toBe(false);
      expect(result.message).toContain("does not match");
    });

    it("returns bad request when shared folder name is empty string", async () => {
      const result = await command.run(object, makeRequest({ name: "" }) as any, makeOptions());
      expect(result.success).toBe(false);
      expect(result.message).toContain("Collection name is required");
    });

    it("returns bad request when shared folder name is whitespace only", async () => {
      const result = await command.run(object, makeRequest({ name: "   " }) as any, makeOptions());
      expect(result.success).toBe(false);
      expect(result.message).toContain("Collection name is required");
    });

    it("returns bad request when shared folder name is null", async () => {
      const result = await command.run(object, makeRequest({ name: null }) as any, makeOptions());
      expect(result.success).toBe(false);
      expect(result.message).toContain("Collection name is required");
    });

    it("returns error when no org encryption key is found", async () => {
      keyService.orgKeys$.mockReturnValue(of(null));
      const result = await command.run(object, makeRequest() as any, makeOptions());
      expect(result.success).toBe(false);
      expect(result.message).toContain("No encryption key for this organization");
    });

    it("returns bad request when no active user is found", async () => {
      accountService.activeAccount$ = of(null);
      const result = await command.run(object, makeRequest() as any, makeOptions());
      expect(result.success).toBe(false);
      expect(result.message).toContain("Null or undefined account");
    });

    it("creates shared folder successfully with groups and users provided", async () => {
      const groups = [{ id: "group-1", readOnly: false, hidePasswords: false, manage: true }];
      const users = [{ id: "user-1", readOnly: false, hidePasswords: false, manage: true }];
      const result = await command.run(
        object,
        makeRequest({ groups, users }) as any,
        makeOptions(),
      );
      expect(result.success).toBe(true);
      expect(encryptService.encryptString).toHaveBeenCalledWith("My Collection", mockOrgKey);
      expect(apiService.postCollection).toHaveBeenCalledWith(
        validOrgId,
        expect.objectContaining({ name: mockEncString.encryptedString }),
      );
    });

    it("handles null groups by passing null to the request", async () => {
      const result = await command.run(object, makeRequest({ groups: null }) as any, makeOptions());
      expect(result.success).toBe(true);
      expect(apiService.postCollection).toHaveBeenCalled();
    });

    it("defaults users to the current org user when users is null", async () => {
      const result = await command.run(object, makeRequest({ users: null }) as any, makeOptions());
      expect(result.success).toBe(true);
      expect(apiService.postCollection).toHaveBeenCalledWith(
        validOrgId,
        expect.objectContaining({
          users: [expect.objectContaining({ id: orgUserId })],
        }),
      );
    });

    it("returns error when the API call fails", async () => {
      apiService.postCollection.mockRejectedValue(new Error("API error"));
      const result = await command.run(object, makeRequest() as any, makeOptions());
      expect(result.success).toBe(false);
      expect(result.message).toContain("API error");
    });

    it("response groups/users reflect server values, not request values", async () => {
      const requestGroups = [
        { id: "fake-group-id", readOnly: false, hidePasswords: false, manage: true },
      ];
      apiService.postCollection.mockResolvedValue({
        id: "new-collection-id",
        groups: [],
        users: [],
      } as any);
      const result = await command.run(
        object,
        makeRequest({ groups: requestGroups }) as any,
        makeOptions(),
      );
      expect(result.success).toBe(true);
      const data = result.data as any;
      expect(data.groups).toEqual([]);
      expect(data.users).toEqual([]);
    });
  });

  describe("item", () => {
    const importedKey = {
      privateKey: "imported_private_key",
      publicKey: "imported_public_key",
      fingerprint: "imported_fingerprint",
    } as sdkInternal.SshKeyView;

    // `bw create item` takes base64-encoded JSON.
    const encode = (item: object) => Buffer.from(JSON.stringify(item)).toString("base64");

    const sshKeyItem = () =>
      encode({
        type: CipherType.SshKey,
        name: "SSH key",
        sshKey: {
          privateKey: "request_private_key",
          publicKey: "request_public_key",
          keyFingerprint: "request_fingerprint",
        },
      });

    beforeEach(() => {
      cliRestrictedItemTypesService.isCipherRestricted.mockResolvedValue(false);
      cipherService.createWithServer.mockResolvedValue({ id: "cipher-id" } as any);
    });

    it("stores the SSH key as the SDK imports it", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockReturnValue(importedKey);

      const result = await command.run("item", sshKeyItem(), {});

      expect(result.success).toBe(true);
      expect(sdkInternal.import_ssh_key).toHaveBeenCalledWith("request_private_key");
      expect(cipherService.createWithServer).toHaveBeenCalledWith(
        expect.objectContaining({
          sshKey: expect.objectContaining({
            privateKey: "imported_private_key",
            publicKey: "imported_public_key",
            keyFingerprint: "imported_fingerprint",
          }),
        }),
        userId,
      );
    });

    it("returns bad request when the SDK cannot import the SSH key", async () => {
      jest.spyOn(sdkInternal, "import_ssh_key").mockImplementation(() => {
        throw { variant: "Parsing" };
      });

      const result = await command.run("item", sshKeyItem(), {});

      expect(result.success).toBe(false);
      expect(result.message).toContain("Parsing");
      expect(cipherService.createWithServer).not.toHaveBeenCalled();
    });
  });
});
