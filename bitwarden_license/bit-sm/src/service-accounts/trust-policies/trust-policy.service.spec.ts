import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountInfo, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { OrgKey } from "@bitwarden/common/types/key";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import {
  CsprngArray,
  DECRYPT_ERROR,
  EncryptService,
  EncString,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";

import { TrustPolicyService } from "./trust-policy.service";

const SomeOrganization = "some organization" as OrganizationId;
const SomeOrgKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as OrgKey;

const policyResponse = (overrides: Record<string, unknown> = {}) => ({
  Id: "policy-id",
  ServiceAccountId: "sa-id",
  OrganizationId: SomeOrganization,
  Name: "2.encrypted-name|iv|mac",
  IssuerUrl: "https://oidc.example.com",
  Template: "kubernetes",
  Namespace: "prod",
  ServiceAccount: "api",
  CreationDate: "2026-01-01T00:00:00Z",
  RevisionDate: "2026-01-02T00:00:00Z",
  ...overrides,
});

describe("TrustPolicyService", () => {
  let sut: TrustPolicyService;
  let apiService: MockProxy<ApiService>;
  let encryptService: MockProxy<EncryptService>;
  let keyService: MockProxy<KeyService>;
  const accountService = mock<AccountService>();

  beforeEach(() => {
    apiService = mock<ApiService>();
    encryptService = mock<EncryptService>();
    keyService = mock<KeyService>();

    const userId = "user" as UserId;
    accountService.activeAccount$ = new BehaviorSubject({
      id: userId,
      ...mockAccountInfoWith({ email: "a@example.com", name: "a" }),
    } as { id: UserId } & AccountInfo);
    keyService.orgKeys$.mockReturnValue(
      new BehaviorSubject({ [SomeOrganization]: SomeOrgKey } as Record<OrganizationId, OrgKey>),
    );
    encryptService.encryptString.mockImplementation(
      async (plain) => new EncString(`2.${plain}|iv|mac`),
    );
    encryptService.decryptString.mockResolvedValue("policy name");

    sut = new TrustPolicyService(
      apiService,
      encryptService,
      keyService,
      accountService,
      mock<LogService>(),
    );
  });

  it("lists policies from the trust-policies route and decrypts names", async () => {
    apiService.send.mockResolvedValue({ Data: [policyResponse()] });

    const result = await sut.getTrustPolicies(SomeOrganization, "sa-id");

    expect(apiService.send.mock.calls[0][0]).toBe("GET");
    expect(apiService.send.mock.calls[0][1]).toBe("/service-accounts/sa-id/trust-policies");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: "policy-id",
      name: "policy name",
      issuerUrl: "https://oidc.example.com",
      template: "kubernetes",
      namespace: "prod",
      serviceAccount: "api",
    });
    expect(result[0].creationDate).toEqual(new Date("2026-01-01T00:00:00Z"));
  });

  it("leaves namespace and service account undefined when the server omits them", async () => {
    apiService.send.mockResolvedValue({
      Data: [policyResponse({ Namespace: null, ServiceAccount: null })],
    });

    const [view] = await sut.getTrustPolicies(SomeOrganization, "sa-id");

    expect(view.namespace).toBeUndefined();
    expect(view.serviceAccount).toBeUndefined();
  });

  it("shows a decrypt error placeholder when the name cannot be decrypted", async () => {
    encryptService.decryptString.mockRejectedValue(new Error("bad"));
    apiService.send.mockResolvedValue({ Data: [policyResponse()] });

    const [view] = await sut.getTrustPolicies(SomeOrganization, "sa-id");

    expect(view.name).toBe(DECRYPT_ERROR);
  });

  it("posts an encrypted name and the template inputs, never raw conditions", async () => {
    apiService.send.mockResolvedValue(policyResponse());

    const view = await sut.createKubernetesTrustPolicy(SomeOrganization, "sa-id", {
      name: "prod cluster",
      issuerUrl: "https://oidc.example.com",
      namespace: "prod",
      serviceAccount: "api",
    });

    const [method, path, body] = apiService.send.mock.calls[0];
    expect(method).toBe("POST");
    expect(path).toBe("/service-accounts/sa-id/trust-policies");
    expect(encryptService.encryptString).toHaveBeenCalledWith("prod cluster", SomeOrgKey);
    expect((body as any).name.encryptedString).toBe("2.prod cluster|iv|mac");
    expect(body).toMatchObject({
      issuerUrl: "https://oidc.example.com",
      template: "kubernetes",
      namespace: "prod",
      serviceAccount: "api",
    });
    expect(Object.keys(body as object).sort()).toEqual(
      ["issuerUrl", "name", "namespace", "serviceAccount", "template"].sort(),
    );
    expect(view.id).toBe("policy-id");
  });

  it("deletes by id and notifies subscribers", async () => {
    apiService.send.mockResolvedValue(undefined);
    const emitted = jest.fn();
    sut.trustPolicy$.subscribe(emitted);

    await sut.deleteTrustPolicy("sa-id", "policy-id");

    expect(apiService.send.mock.calls[0][0]).toBe("DELETE");
    expect(apiService.send.mock.calls[0][1]).toBe(
      "/service-accounts/sa-id/trust-policies/policy-id",
    );
    expect(emitted).toHaveBeenCalledTimes(1);
  });
});
