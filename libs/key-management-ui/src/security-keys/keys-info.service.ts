import { inject, Injectable } from "@angular/core";
import { catchError, map, Observable, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { asUuid, SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import {
  KeyInfo,
  KeyInfoAlgorithm,
  OrganizationId as SdkOrganizationId,
} from "@bitwarden/sdk-internal";

/**
 * One row of a key table.
 */
export interface KeyRow {
  /** The i18n key of the key's name. */
  name: string;
  /** The algorithm's display name, e.g. `ML-DSA-44`. */
  algorithm: string;
  /** The hex-encoded key ID. `undefined` for key types without an ID, such as RSA keys. */
  keyId: string | undefined;
}

/**
 * Keys grouped by key type.
 */
export interface KeyTables {
  signature: KeyRow[];
  publicKeyEncryption: KeyRow[];
  symmetric: KeyRow[];
}

const ALGORITHM_NAMES: Record<KeyInfoAlgorithm, string> = {
  Aes256CbcHmac: "AES-256-CBC-HMAC-SHA256",
  XChaCha20Poly1305: "XChaCha20-Poly1305",
  Aes256Gcm: "AES-256-GCM",
  XAes256Gcm: "XAES-256-GCM",
  RsaOaepSha1: "RSA-OAEP-SHA1",
  MlDsa44: "ML-DSA-44",
};

const NO_KEYS: KeyTables = { signature: [], publicKeyEncryption: [], symmetric: [] };

/**
 * Reads the algorithm and key ID of user and organization keys from the SDK.
 */
@Injectable({ providedIn: "root" })
export class KeysInfoService {
  private readonly accountService = inject(AccountService);
  private readonly sdkService = inject(SdkService);

  /**
   * The active user's keys. Emits no keys while the SDK client or the user key is unavailable.
   */
  readonly userKeys$: Observable<KeyTables> = this.accountService.activeAccount$.pipe(
    getUserId,
    switchMap((userId) => this.sdkService.userClient$(userId)),
    map((sdk) => {
      if (sdk == null) {
        return NO_KEYS;
      }

      using ref = sdk.take();
      const info = ref.value.crypto().user_keys_info();
      return {
        signature: rows("userSigningKey", info.signingKey),
        publicKeyEncryption: rows("userPrivateKey", info.privateKey),
        symmetric: rows("userEncryptionKey", info.userKey),
      };
    }),
    catchError(() => of(NO_KEYS)),
  );

  /**
   * The organization's keys. Emits no keys while the SDK client or the organization key is
   * unavailable.
   */
  organizationKeys$(organizationId: OrganizationId): Observable<KeyTables> {
    return this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.sdkService.userClient$(userId)),
      map((sdk) => {
        if (sdk == null) {
          return NO_KEYS;
        }

        using ref = sdk.take();
        const info = ref.value
          .crypto()
          .organization_keys_info(asUuid<SdkOrganizationId>(organizationId));
        return {
          signature: [],
          publicKeyEncryption: rows("organizationPrivateKey", info.privateKey),
          symmetric: rows("organizationEncryptionKey", info.organizationKey),
        };
      }),
      catchError(() => of(NO_KEYS)),
    );
  }
}

/** Builds the rows for one key, which may be absent. */
function rows(name: string, key: KeyInfo | undefined): KeyRow[] {
  if (key == null) {
    return [];
  }

  return [{ name, algorithm: ALGORITHM_NAMES[key.algorithm], keyId: key.keyId ?? undefined }];
}
