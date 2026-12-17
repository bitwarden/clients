// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { filter, firstValueFrom, map, Subject, switchMap } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { ListResponse } from "@bitwarden/common/models/response/list.response";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import {
  DECRYPT_ERROR,
  EncryptService,
  EncString,
  KeyGenerationService,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";

import { AccessTokenRequest } from "../models/requests/access-token.request";
import { ApiKeyKind } from "../models/requests/api-key-kind";
import { RevokeAccessTokensRequest } from "../models/requests/revoke-access-tokens.request";
import { AccessTokenCreationResponse } from "../models/responses/access-token-creation.response";
import { AccessTokenResponse } from "../models/responses/access-tokens.response";
import { AccessTokenView } from "../models/view/access-token.view";

export class AccessService {
  private readonly _accessTokenVersion = "0";
  private readonly _decryptOnlySegment = "sm-decrypt";
  protected _accessToken: Subject<AccessTokenView> = new Subject();

  accessToken$ = this._accessToken.asObservable();

  constructor(
    private keyService: KeyService,
    private apiService: ApiService,
    private keyGenerationService: KeyGenerationService,
    private encryptService: EncryptService,
    private accountService: AccountService,
    private logService: LogService,
  ) {}

  async getAccessTokens(
    organizationId: string,
    serviceAccountId: string,
  ): Promise<AccessTokenView[]> {
    const r = await this.apiService.send(
      "GET",
      "/service-accounts/" + serviceAccountId + "/access-tokens",
      null,
      true,
      true,
    );
    const results = new ListResponse(r, AccessTokenResponse);

    return await this.createAccessTokenViews(organizationId, results.data);
  }

  private getOrganizationKey$(organizationId: string) {
    return this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.keyService.orgKeys$(userId)),
      filter((orgKeys) => !!orgKeys),
      map((organizationKeysById) => organizationKeysById[organizationId as OrganizationId]),
    );
  }

  private async getOrganizationKey(organizationId: string): Promise<SymmetricCryptoKey> {
    return await firstValueFrom(this.getOrganizationKey$(organizationId));
  }

  async createAccessToken(
    organizationId: string,
    serviceAccountId: string,
    accessTokenView: AccessTokenView,
  ): Promise<string> {
    return await this.createKeyString(
      organizationId,
      serviceAccountId,
      accessTokenView,
      ApiKeyKind.AccessToken,
    );
  }

  /**
   * Mints a decrypt-only key for OIDC token exchange. It uses the same seed, derived key and
   * encrypted payload as an access token, posted to the separate decrypt-keys route. The key can only
   * be used with the token-exchange grant; it cannot sign in with client credentials.
   * Format: `0.sm-decrypt.<apiKeyId>.<clientSecret>:<b64 seed>`.
   */
  async createDecryptOnlyKey(
    organizationId: string,
    serviceAccountId: string,
    accessTokenView: AccessTokenView,
  ): Promise<string> {
    return await this.createKeyString(
      organizationId,
      serviceAccountId,
      accessTokenView,
      ApiKeyKind.DecryptOnly,
    );
  }

  private async createKeyString(
    organizationId: string,
    serviceAccountId: string,
    accessTokenView: AccessTokenView,
    kind: ApiKeyKind,
  ): Promise<string> {
    const key = await this.keyGenerationService.createKeyWithPurpose(
      128,
      "sm-access-token",
      "bitwarden-accesstoken",
    );

    const request = await this.createAccessTokenRequest(
      organizationId,
      key.derivedKey,
      accessTokenView,
    );
    const r = await this.apiService.send(
      "POST",
      "/service-accounts/" +
        serviceAccountId +
        (kind === ApiKeyKind.DecryptOnly ? "/decrypt-keys" : "/access-tokens"),
      request,
      true,
      true,
    );
    const result = new AccessTokenCreationResponse(r);
    this._accessToken.next(null);
    const keyB64 = Utils.fromBufferToB64(key.material);
    const segment = kind === ApiKeyKind.DecryptOnly ? `${this._decryptOnlySegment}.` : "";
    return `${this._accessTokenVersion}.${segment}${result.id}.${result.clientSecret}:${keyB64}`;
  }

  async revokeAccessTokens(serviceAccountId: string, accessTokenIds: string[]): Promise<void> {
    const request = new RevokeAccessTokensRequest();
    request.ids = accessTokenIds;

    await this.apiService.send(
      "POST",
      "/service-accounts/" + serviceAccountId + "/access-tokens/revoke",
      request,
      true,
      false,
    );

    this._accessToken.next(null);
  }

  private async createAccessTokenRequest(
    organizationId: string,
    encryptionKey: SymmetricCryptoKey,
    accessTokenView: AccessTokenView,
  ): Promise<AccessTokenRequest> {
    const organizationKey = await this.getOrganizationKey(organizationId);
    const accessTokenRequest = new AccessTokenRequest();
    const [name, encryptedPayload, key] = await Promise.all([
      await this.encryptService.encryptString(accessTokenView.name, organizationKey),
      await this.encryptService.encryptString(
        JSON.stringify({ encryptionKey: organizationKey.keyB64 }),
        encryptionKey,
      ),
      await this.encryptService.encryptString(encryptionKey.keyB64, organizationKey),
    ]);

    accessTokenRequest.name = name;
    accessTokenRequest.encryptedPayload = encryptedPayload;
    accessTokenRequest.key = key;
    accessTokenRequest.expireAt = accessTokenView.expireAt;
    return accessTokenRequest;
  }

  private async createAccessTokenViews(
    organizationId: string,
    accessTokenResponses: AccessTokenResponse[],
  ): Promise<AccessTokenView[]> {
    const orgKey = await this.getOrganizationKey(organizationId);
    return await Promise.all(
      accessTokenResponses.map(async (s) => {
        const view = new AccessTokenView();
        view.id = s.id;
        try {
          const encString = new EncString(s.name);
          view.name = await this.encryptService.decryptString(encString, orgKey);
        } catch (error) {
          this.logService.error("Error decrypting access token name", error);
          view.name = DECRYPT_ERROR;
        }
        view.scopes = s.scopes;
        // Servers without decrypt-only keys omit the kind; those keys are all access tokens.
        view.kind = s.kind ?? ApiKeyKind.AccessToken;
        view.expireAt = s.expireAt ? new Date(s.expireAt) : null;
        view.creationDate = new Date(s.creationDate);
        view.revisionDate = new Date(s.revisionDate);
        return view;
      }),
    );
  }
}
