import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountInfo, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { OrgKey } from "@bitwarden/common/types/key";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import {
  CsprngArray,
  EncryptService,
  EncString,
  KeyGenerationService,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";

import { AccessTokenView } from "../models/view/access-token.view";

import { AccessService } from "./access.service";

// Shared with the bitwarden-access-token crate test vector (sdk-internal). The client id is the
// bare api key GUID.
const VectorId = "ec2c1d46-6a4b-4751-a310-af9601317f2d";
const VectorSecret = "C2IgxjjLF7qSshsbwe8JGcbM075YXw";
const VectorSeedB64 = "X8vbvA0bduihIDe/qrzIQQ==";
const DecryptKeyVector = `0.sm-decrypt.${VectorId}.${VectorSecret}:${VectorSeedB64}`;
const AccessTokenVector = `0.${VectorId}.${VectorSecret}:${VectorSeedB64}`;

const SomeOrganization = "some organization" as OrganizationId;
const SomeOrgKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as OrgKey;
const DerivedKey = new SymmetricCryptoKey(new Uint8Array(64).fill(7) as CsprngArray);

describe("AccessService", () => {
  let sut: AccessService;
  let apiService: MockProxy<ApiService>;
  let encryptService: MockProxy<EncryptService>;
  let keyGenerationService: MockProxy<KeyGenerationService>;
  let keyService: MockProxy<KeyService>;
  const accountService = mock<AccountService>();

  beforeEach(() => {
    apiService = mock<ApiService>();
    encryptService = mock<EncryptService>();
    keyGenerationService = mock<KeyGenerationService>();
    keyService = mock<KeyService>();

    const userId = "user" as UserId;
    accountService.activeAccount$ = new BehaviorSubject({
      id: userId,
      ...mockAccountInfoWith({ email: "a@example.com", name: "a" }),
    } as { id: UserId } & AccountInfo);
    keyService.orgKeys$.mockReturnValue(
      new BehaviorSubject({ [SomeOrganization]: SomeOrgKey } as Record<OrganizationId, OrgKey>),
    );
    keyGenerationService.createKeyWithPurpose.mockResolvedValue({
      salt: "salt",
      material: Utils.fromB64ToArray(VectorSeedB64) as CsprngArray,
      derivedKey: DerivedKey,
    });
    encryptService.encryptString.mockImplementation(
      async (plain, key) => new EncString(`2.${plain}|${key.keyB64}|mac`),
    );
    apiService.send.mockResolvedValue({
      Id: VectorId,
      ClientSecret: VectorSecret,
      Name: "n",
    });

    sut = new AccessService(
      keyService,
      apiService,
      keyGenerationService,
      encryptService,
      accountService,
      mock<LogService>(),
    );
  });

  const view = () => {
    const v = new AccessTokenView();
    v.name = "key name";
    v.expireAt = undefined;
    return v;
  };

  it("builds the decrypt-only key string in the shared vector format", async () => {
    const result = await sut.createDecryptOnlyKey(SomeOrganization, "sa-id", view());
    expect(result).toBe(DecryptKeyVector);
  });

  it("keeps the access token string format unchanged", async () => {
    const result = await sut.createAccessToken(SomeOrganization, "sa-id", view());
    expect(result).toBe(AccessTokenVector);
  });

  it("wraps the payload and key byte-identically to the access token path", async () => {
    await sut.createAccessToken(SomeOrganization, "sa-id", view());
    await sut.createDecryptOnlyKey(SomeOrganization, "sa-id", view());

    const [, , tokenRequest] = apiService.send.mock.calls[0];
    const [, , decryptRequest] = apiService.send.mock.calls[1];
    expect(decryptRequest).toMatchObject({
      name: (tokenRequest as any).name,
      encryptedPayload: (tokenRequest as any).encryptedPayload,
      key: (tokenRequest as any).key,
    });
    expect(keyGenerationService.createKeyWithPurpose).toHaveBeenNthCalledWith(
      2,
      128,
      "sm-access-token",
      "bitwarden-accesstoken",
    );
  });

  it("posts decrypt-only keys to the decrypt-keys route and access tokens to access-tokens", async () => {
    await sut.createAccessToken(SomeOrganization, "sa-id", view());
    await sut.createDecryptOnlyKey(SomeOrganization, "sa-id", view());

    expect(apiService.send.mock.calls[0][0]).toBe("POST");
    expect(apiService.send.mock.calls[0][1]).toBe("/service-accounts/sa-id/access-tokens");
    expect(apiService.send.mock.calls[1][0]).toBe("POST");
    expect(apiService.send.mock.calls[1][1]).toBe("/service-accounts/sa-id/decrypt-keys");
    expect((apiService.send.mock.calls[1][2] as any).kind).toBeUndefined();
  });

  it("lists keys from the access-tokens route and exposes the kind", async () => {
    encryptService.decryptString.mockResolvedValue("decrypted");
    apiService.send.mockResolvedValue({
      Data: [
        {
          Id: "a",
          Name: "2.a|b|c",
          Scopes: [],
          Kind: 0,
          CreationDate: "2026-01-01",
          RevisionDate: "2026-01-01",
        },
        {
          Id: "b",
          Name: "2.a|b|c",
          Scopes: [],
          Kind: 1,
          CreationDate: "2026-01-01",
          RevisionDate: "2026-01-01",
        },
        {
          Id: "c",
          Name: "2.a|b|c",
          Scopes: [],
          CreationDate: "2026-01-01",
          RevisionDate: "2026-01-01",
        },
      ],
    });

    const result = await sut.getAccessTokens(SomeOrganization, "sa-id");

    expect(apiService.send.mock.calls[0][1]).toBe("/service-accounts/sa-id/access-tokens");
    expect(result.map((r) => r.kind)).toEqual([0, 1, 0]);
  });
});
