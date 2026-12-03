// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import {
  Argon2KdfConfig,
  EncString,
  KdfConfig,
  KdfType,
  PBKDF2KdfConfig,
} from "@bitwarden/legacy-crypto";
import { KeyConnectorUnlockData } from "@bitwarden/unlock";

import { PrivateKeysResponseModel } from "../../../key-management/keys/response/private-keys.response";
import { BaseResponse } from "../../../models/response/base.response";
import {
  IncompleteServerResponseError,
  UnexpectedServerResponseError,
  UserFacingError,
  errorMessageOf,
} from "../../../platform/errors";

import { MasterPasswordPolicyResponse } from "./master-password-policy.response";
import { UserDecryptionOptionsResponse } from "./user-decryption-options/user-decryption-options.response";

export class IdentityTokenResponse extends BaseResponse {
  // Authentication Information
  accessToken: string;
  expiresIn?: number;
  refreshToken?: string;
  tokenType: string;

  // Decryption Information

  /**
   * privateKey is actually userKeyEncryptedPrivateKey
   * @deprecated Use {@link accountKeysResponseModel} instead
   */
  privateKey: string;

  // TODO: https://bitwarden.atlassian.net/browse/PM-30124 - Rename to just accountKeys
  accountKeysResponseModel: PrivateKeysResponseModel | null = null;

  /**
   * key is actually masterKeyEncryptedUserKey
   * @deprecated Use {@link userDecryptionOptions.masterPasswordUnlock.masterKeyWrappedUserKey} instead
   */
  key?: EncString;
  twoFactorToken: string;
  kdfConfig: KdfConfig;
  forcePasswordReset: boolean;
  masterPasswordPolicy: MasterPasswordPolicyResponse;
  apiUseKeyConnector: boolean;

  userDecryptionOptions?: UserDecryptionOptionsResponse;

  constructor(response: unknown) {
    super(response);

    const accessToken = this.getResponseProperty("access_token");
    if (accessToken == null || typeof accessToken !== "string") {
      throw new UnexpectedServerResponseError(
        "Identity response does not contain a valid access token",
      );
    }
    const tokenType = this.getResponseProperty("token_type");
    if (tokenType == null || typeof tokenType !== "string") {
      throw new UnexpectedServerResponseError(
        "Identity response does not contain a valid token type",
      );
    }
    this.accessToken = accessToken;
    this.tokenType = tokenType;

    const expiresIn = this.getResponseProperty("expires_in");
    if (expiresIn != null && typeof expiresIn === "number") {
      this.expiresIn = expiresIn;
    }
    const refreshToken = this.getResponseProperty("refresh_token");
    if (refreshToken != null && typeof refreshToken === "string") {
      this.refreshToken = refreshToken;
    }

    this.privateKey = this.getResponseProperty("PrivateKey");
    if (this.getResponseProperty("AccountKeys") != null) {
      this.accountKeysResponseModel = asIncompleteServerResponse(
        () => new PrivateKeysResponseModel(this.getResponseProperty("AccountKeys")),
      );
    }
    const key = this.getResponseProperty("Key");
    if (key) {
      this.key = new EncString(key);
    }
    this.twoFactorToken = this.getResponseProperty("TwoFactorToken");

    const kdf = this.getResponseProperty("Kdf");
    const kdfIterations = this.getResponseProperty("KdfIterations");
    const kdfMemory = this.getResponseProperty("KdfMemory");
    const kdfParallelism = this.getResponseProperty("KdfParallelism");

    switch (kdf) {
      case KdfType.PBKDF2_SHA256:
        this.kdfConfig = asIncompleteServerResponse(() => new PBKDF2KdfConfig(kdfIterations));
        break;
      case KdfType.Argon2id:
        this.kdfConfig = asIncompleteServerResponse(
          () => new Argon2KdfConfig(kdfIterations, kdfMemory, kdfParallelism),
        );
        break;
      default:
        throw new IncompleteServerResponseError("kdf is required on IdentityTokenResponse");
    }

    this.forcePasswordReset = this.getResponseProperty("ForcePasswordReset");
    this.apiUseKeyConnector = this.getResponseProperty("ApiUseKeyConnector");

    this.masterPasswordPolicy = new MasterPasswordPolicyResponse(
      this.getResponseProperty("MasterPasswordPolicy"),
    );

    const userDecryptionOptions = this.getResponseProperty("UserDecryptionOptions");
    if (userDecryptionOptions != null && typeof userDecryptionOptions === "object") {
      this.userDecryptionOptions = asIncompleteServerResponse(
        () => new UserDecryptionOptionsResponse(userDecryptionOptions),
      );
    }
  }

  hasMasterKeyEncryptedUserKey(): boolean {
    return Boolean(this.key);
  }

  canUnlockWithKeyConnector(): boolean {
    // A key connector option may be present if the user has not yet enrolled into key-connector, but is supposed
    // to enroll, just after key-connector has been enabled for the organization. Thus, we need to check that the
    // master password is also not present. Upon migration, the master-password will be removed from the user.
    //
    // A newly JIT-provisioned SSO user in a key-connector organization has neither a master password nor a
    // wrapped user key yet; their key-connector key is created during the domain confirmation flow. Without a
    // wrapped user key there is nothing to unwrap, so unlock is not possible from this response.
    //
    // Ideally, the server would track key connector enrollment, and deliver a status indicating whether the user
    // is enrolled fully, or needs migration, but this is currently not present.
    return (
      this.userDecryptionOptions?.keyConnectorOption != null &&
      this.userDecryptionOptions.hasMasterPassword == false &&
      this.hasMasterKeyEncryptedUserKey()
    );
  }

  intoKeyConnectorUnlockData(): KeyConnectorUnlockData {
    if (!this.canUnlockWithKeyConnector()) {
      throw new Error("Identity token response cannot be used for key connector unlock");
    }

    return {
      url: this.userDecryptionOptions!.keyConnectorOption.keyConnectorUrl,
      keyConnectorKeyWrappedUserKey: this.key!.toSdk(),
    };
  }
}

/**
 * Nested response models throw plain errors for missing fields. Here they mean a truncated
 * /connect/token body or a server too old for this client, so they become a user-facing error.
 */
function asIncompleteServerResponse<T>(parse: () => T): T {
  try {
    return parse();
  } catch (e) {
    if (e instanceof UserFacingError) {
      throw e;
    }
    throw new IncompleteServerResponseError(errorMessageOf(e), { cause: e });
  }
}
