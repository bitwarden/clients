import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountInfo, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { OrgKey } from "@bitwarden/common/types/key";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import {
  CsprngArray,
  EncryptService,
  EncString,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";

import { SecretExpirationStatus } from "../models/secret-expiration-status";
import { SecretAccessPoliciesView } from "../models/view/access-policies/secret-access-policies.view";
import { SecretView } from "../models/view/secret.view";
import { AccessPolicyService } from "../shared/access-policies/access-policy.service";

import { SecretService } from "./secret.service";

const SomeCsprngArray = new Uint8Array(64) as CsprngArray;
const SomeOrganization = "some organization" as OrganizationId;
const AnotherOrganization = "another organization" as OrganizationId;
const SomeOrgKey = new SymmetricCryptoKey(SomeCsprngArray) as OrgKey;
const AnotherOrgKey = new SymmetricCryptoKey(SomeCsprngArray) as OrgKey;
const OrgRecords: Record<OrganizationId, OrgKey> = {
  [SomeOrganization]: SomeOrgKey,
  [AnotherOrganization]: AnotherOrgKey,
};

describe("SecretService", () => {
  let sut: SecretService;

  const keyService = mock<KeyService>();
  const apiService = mock<ApiService>();
  const encryptService = mock<EncryptService>();
  const accessPolicyService = mock<AccessPolicyService>();
  let accountService: MockProxy<AccountService> = mock<AccountService>();
  const activeAccountSubject = new BehaviorSubject<{ id: UserId } & AccountInfo>({
    id: "testId" as UserId,
    ...mockAccountInfoWith({
      email: "test@example.com",
      name: "Test User",
      emailVerified: true,
    }),
  });

  beforeEach(() => {
    jest.resetAllMocks();

    const orgKey$ = new BehaviorSubject(OrgRecords);
    keyService.orgKeys$.mockReturnValue(orgKey$);

    accountService = mock<AccountService>();
    accountService.activeAccount$ = activeAccountSubject;

    sut = new SecretService(
      keyService,
      apiService,
      encryptService,
      accessPolicyService,
      accountService,
    );

    encryptService.encryptString.mockResolvedValue({
      encryptedString: "mockEncryptedString",
    } as EncString);
    encryptService.decryptString.mockResolvedValue(mockUnencryptedData);
  });

  it("instantiates", () => {
    expect(sut).not.toBeFalsy();
  });

  describe("create", () => {
    it("emits the secret created", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      sut.secret$.subscribe((secret) => {
        expect(secret).toBeDefined();
        expect(secret).toEqual(expectedSecretView);
      });

      await sut.create("organizationId", secretView, secretAccessPoliciesView);
    });
  });

  describe("update", () => {
    it("emits the secret updated", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      sut.secret$.subscribe((secret) => {
        expect(secret).toBeDefined();
        expect(secret).toEqual(expectedSecretView);
      });

      await sut.update("organizationId", secretView, secretAccessPoliciesView);
    });

    it("returns the updated secret", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      const result = await sut.update("organizationId", secretView, secretAccessPoliciesView);

      expect(result).toEqual(expectedSecretView);
    });

    it("leaves access policies unchanged when none are given", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      await sut.update("organizationId", secretView, undefined, true);

      expect(accessPolicyService.getSecretAccessPoliciesRequest).not.toHaveBeenCalled();
      expect(apiService.send).toHaveBeenCalledWith(
        "PUT",
        "/secrets/" + secretView.id,
        expect.objectContaining({ accessPoliciesRequests: null, valueChanged: true }),
        true,
        true,
      );
    });
  });

  describe("create without access policies", () => {
    it("returns the created secret and sends no access policies", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      const result = await sut.create("organizationId", secretView);

      expect(result).toEqual(expectedSecretView);
      expect(accessPolicyService.getSecretAccessPoliciesRequest).not.toHaveBeenCalled();
      expect(apiService.send).toHaveBeenCalledWith(
        "POST",
        "/organizations/organizationId/secrets",
        expect.objectContaining({ accessPoliciesRequests: null }),
        true,
        true,
      );
    });
  });

  describe("restoreVersion", () => {
    it("restores the version and returns the secret", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      const result = await sut.restoreVersion("secret-id", "version-id");

      expect(apiService.send).toHaveBeenCalledWith(
        "PUT",
        "/secrets/secret-id/versions/restore",
        { versionId: "version-id" },
        true,
        true,
      );
      expect(result).toEqual(expectedSecretView);
    });
  });

  describe("expiration", () => {
    const expiresAt = "2027-06-01T16:45:12.345Z";

    function sentRequest() {
      return apiService.send.mock.calls[0][2];
    }

    it("reads the expiration date and status from a single secret", async () => {
      apiService.send.mockResolvedValue({
        ...mockedSecretResponse,
        expiresAt,
        expirationStatus: 1,
      });

      const result = await sut.getBySecretId("secret-id");

      expect(result.expiresAt).toBe(expiresAt);
      expect(result.expirationStatus).toBe(SecretExpirationStatus.ExpiringSoon);
    });

    it("reads a secret that never expires", async () => {
      apiService.send.mockResolvedValue({
        ...mockedSecretResponse,
        expiresAt: null,
        expirationStatus: null,
      });

      const result = await sut.getBySecretId("secret-id");

      expect(result.expiresAt).toBeNull();
      expect(result.expirationStatus).toBeNull();
    });

    it("sends nothing about expiration when creating a secret without a date", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      await sut.create("organizationId", secretView);

      expect(sentRequest()).not.toHaveProperty("expiresAt");
      expect(sentRequest()).not.toHaveProperty("expiresAtChanged");
    });

    it("sends the expiration date when creating a secret with one", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      await sut.create("organizationId", { ...secretView, expiresAt });

      expect(sentRequest().expiresAt).toBe(expiresAt);
      expect(sentRequest()).not.toHaveProperty("expiresAtChanged");
    });

    it("sends nothing about expiration when updating without a date change", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      await sut.update("organizationId", { ...secretView, expiresAt }, undefined, true);

      expect(sentRequest()).not.toHaveProperty("expiresAt");
      expect(sentRequest()).not.toHaveProperty("expiresAtChanged");
    });

    it("sends the new date and marks it as changed when the date changed", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      await sut.update("organizationId", { ...secretView, expiresAt }, undefined, false, true);

      expect(sentRequest()).toEqual(
        expect.objectContaining({ expiresAt, expiresAtChanged: true, valueChanged: false }),
      );
    });

    it("sends an empty date and marks it as changed when the date was cleared", async () => {
      apiService.send.mockResolvedValue(mockedSecretResponse);

      await sut.update("organizationId", { ...secretView }, undefined, false, true);

      expect(sentRequest()).toEqual(
        expect.objectContaining({ expiresAt: null, expiresAtChanged: true }),
      );
    });
  });
});

const mockedSecretResponse: any = {
  id: "001f835c-aa41-4f25-bfbf-b18d0103a1db",
  organizationId: "da0eea55-8604-4307-8a24-b187015e3071",
  key: "mockEncryptedString",
  value: "mockEncryptedString",
  note: "mockEncryptedString",
  creationDate: "2024-07-12T15:45:17.49823Z",
  revisionDate: "2024-07-12T15:45:17.49823Z",
  projects: [
    {
      id: "502d93ae-a084-490a-8a64-b187015eb69c",
      name: "mockEncryptedString",
    },
  ],
  read: true,
  write: true,
  object: "secret",
};

const secretView: SecretView = {
  id: "001f835c-aa41-4f25-bfbf-b18d0103a1db",
  organizationId: "da0eea55-8604-4307-8a24-b187015e3071",
  name: "key",
  value: "value",
  note: "note",
  creationDate: "2024-06-12T15:45:17.49823Z",
  revisionDate: "2024-06-12T15:45:17.49823Z",
  projects: [
    {
      id: "502d93ae-a084-490a-8a64-b187015eb69c",
      name: "project-name",
      decryptionError: false,
    },
  ],
  read: true,
  write: true,
};

const secretAccessPoliciesView: SecretAccessPoliciesView = {
  userAccessPolicies: [],
  groupAccessPolicies: [],
  serviceAccountAccessPolicies: [],
};

const mockUnencryptedData = "mockUnEncryptedString";

const expectedSecretView: SecretView = {
  id: "001f835c-aa41-4f25-bfbf-b18d0103a1db",
  organizationId: "da0eea55-8604-4307-8a24-b187015e3071",
  name: mockUnencryptedData,
  value: mockUnencryptedData,
  note: mockUnencryptedData,
  creationDate: "2024-07-12T15:45:17.49823Z",
  revisionDate: "2024-07-12T15:45:17.49823Z",
  projects: [
    {
      id: "502d93ae-a084-490a-8a64-b187015eb69c",
      name: mockUnencryptedData,
      decryptionError: false,
    },
  ],
  read: true,
  write: true,
};
