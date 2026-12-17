import { AsyncPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { catchError, map, Observable, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { TableModule, TypographyModule } from "@bitwarden/components";
import { KeyInfoResponse, KeyInfoAlgorithm } from "@bitwarden/sdk-internal";
import { I18nPipe } from "@bitwarden/ui-common";

import { ChangeKdfModule } from "../change-kdf/change-kdf.module";
import { KeyRotationComponent } from "../key-rotation/key-rotation.component";

import { SecurityKeysComponentService } from "./security-keys-component.service";

/**
 * One row of a key table.
 */
interface KeyRow {
  /** The i18n key of the key's name. */
  name: string;
  /** The algorithm's display name, e.g. `ML-DSA-44`. */
  algorithm: string;
  /** The hex-encoded key ID. `undefined` for key types without an ID, such as RSA keys. */
  keyId: string | undefined;
}

/**
 * The user's keys, grouped by key type.
 */
interface KeyTables {
  signature: KeyRow[];
  publicKeyEncryption: KeyRow[];
  symmetric: KeyRow[];
}

/**
 * A table of keys of one type: its title, its description and the property holding its rows.
 */
interface KeyTypeTable {
  title: string;
  description: string;
  keys: keyof KeyTables;
}

const KEY_TYPES: KeyTypeTable[] = [
  { title: "signatureKeys", description: "signatureKeysDesc", keys: "signature" },
  {
    title: "publicKeyEncryptionKeys",
    description: "publicKeyEncryptionKeysDesc",
    keys: "publicKeyEncryption",
  },
  { title: "symmetricKeys", description: "symmetricKeysDesc", keys: "symmetric" },
];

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
 * The master password security, key rotation and keys sections of the keys page.
 */
@Component({
  selector: "key-management-security-keys-settings",
  templateUrl: "security-keys-settings.component.html",
  imports: [
    AsyncPipe,
    I18nPipe,
    TableModule,
    TypographyModule,
    ChangeKdfModule,
    KeyRotationComponent,
  ],
  providers: [SecurityKeysComponentService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecurityKeysSettingsComponent {
  private readonly securityKeysComponentService = inject(SecurityKeysComponentService);
  private readonly accountService = inject(AccountService);
  private readonly sdkService = inject(SdkService);

  protected readonly showChangeKdf$ = this.securityKeysComponentService.showChangeKdf$;
  protected readonly showKeyRotation$ = this.securityKeysComponentService.showKeyRotation$;
  protected readonly keyTypes = KEY_TYPES;

  /**
   * The user's keys with their algorithm and key ID. Emits no keys while the SDK client or the
   * user key is unavailable.
   */
  protected readonly userKeys$: Observable<KeyTables> = this.accountService.activeAccount$.pipe(
    getUserId,
    switchMap((userId) => this.sdkService.userClient$(userId)),
    map((sdk) => {
      if (sdk == null) {
        return NO_KEYS;
      }

      using ref = sdk.take();
      const info = ref.value.crypto().user_keys_info();
      return {
        signature: keyRows("userSigningKey", info.signingKey),
        publicKeyEncryption: keyRows("userPrivateKey", info.privateKey),
        symmetric: keyRows("userEncryptionKey", info.userKey),
      };
    }),
    catchError(() => of(NO_KEYS)),
  );
}

/** Builds the rows for one key, which may be absent. */
function keyRows(name: string, key: KeyInfoResponse | undefined): KeyRow[] {
  if (key == null) {
    return [];
  }

  return [{ name, algorithm: ALGORITHM_NAMES[key.algorithm], keyId: key.keyId ?? undefined }];
}
