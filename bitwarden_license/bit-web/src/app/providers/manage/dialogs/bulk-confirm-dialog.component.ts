import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { firstValueFrom, map, Observable, switchMap } from "rxjs";

import { UserNamePipe } from "@bitwarden/angular/pipes/user-name.pipe";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import {
  ProviderUserStatusType,
  ProviderUserBulkConfirmRequest,
  ProviderUserBulkRequest,
} from "@bitwarden/common/provider";
import { ProviderId } from "@bitwarden/common/types/guid";
import { ProviderKey } from "@bitwarden/common/types/key";
import {
  AsyncActionsModule,
  AvatarModule,
  ButtonModule,
  CalloutModule,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogService,
  LinkModule,
  TableModule,
} from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, LegacyCompatKeyService } from "@bitwarden/legacy-crypto";
import { I18nPipe } from "@bitwarden/ui-common";
import {
  BaseBulkConfirmComponent,
  BulkConfirmRow,
} from "@bitwarden/web-vault/app/admin-console/organizations/members/components/bulk/base-bulk-confirm.component";
import { BulkUserDetails } from "@bitwarden/web-vault/app/admin-console/organizations/members/components/bulk/bulk-status.component";
import { AvatarIdPipe } from "@bitwarden/web-vault/app/admin-console/organizations/members/pipes/avatar-id.pipe";

type BulkConfirmDialogParams = {
  providerId: string;
  users: BulkUserDetails[];
};

@Component({
  templateUrl:
    "../../../../../../../apps/web/src/app/admin-console/organizations/members/components/bulk/bulk-confirm-dialog.component.html",
  selector: "provider-bulk-comfirm-dialog",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    AvatarIdPipe,
    AvatarModule,
    ButtonModule,
    CalloutModule,
    DialogModule,
    I18nPipe,
    LinkModule,
    TableModule,
    UserNamePipe,
  ],
})
export class BulkConfirmDialogComponent extends BaseBulkConfirmComponent {
  private readonly dialogParams = inject<BulkConfirmDialogParams>(DIALOG_DATA);
  private readonly apiService = inject(ApiService);
  private readonly accountService = inject(AccountService);
  private readonly keyService = inject(KeyService);
  private readonly legacyCompatKeyService = inject(LegacyCompatKeyService);
  private readonly encryptService = inject(EncryptService);

  protected readonly providerId = this.dialogParams.providerId;
  protected readonly providerKey$: Observable<ProviderKey>;

  /** The public keys the shown fingerprints were made from, keyed by provider user id. */
  private readonly publicKeys = new Map<string, Uint8Array>();

  constructor() {
    super();

    this.users.set(this.dialogParams.users);
    this.providerKey$ = this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.keyService.providerKeys$(userId)),
      map((providerKeysById) => {
        const providerKey = providerKeysById?.[this.providerId as ProviderId];
        if (providerKey == null) {
          throw new Error(`Provider key not found for provider ${this.providerId}`);
        }
        return providerKey;
      }),
    );
  }

  /** The SDK holds no provider key, so providers fetch keys and make fingerprints in TS. */
  protected readonly getFingerprints = async (): Promise<Map<string, string>> => {
    const request = new ProviderUserBulkRequest(this.filteredUsers().map((user) => user.id));
    const response = await this.apiService.postProviderUsersPublicKey(this.providerId, request);

    const fingerprints = new Map<string, string>();
    for (const entry of response.data) {
      const publicKey = Utils.fromB64ToArray(entry.key);
      const fingerprint = await this.legacyCompatKeyService.getFingerprint(entry.userId, publicKey);
      if (fingerprint == null) {
        continue;
      }

      this.publicKeys.set(entry.id, publicKey);
      fingerprints.set(entry.id, fingerprint.join("-"));
    }
    return fingerprints;
  };

  protected readonly isAccepted = (user: BulkUserDetails): boolean =>
    user.status === ProviderUserStatusType.Accepted;

  /** Wraps the provider key to each public key whose fingerprint was shown. */
  protected readonly confirmUsers = async (): Promise<BulkConfirmRow[]> => {
    const providerKey = await firstValueFrom(this.providerKey$);
    const userIdsWithKeys: { id: string; key: string }[] = [];

    for (const user of this.filteredUsers()) {
      const publicKey = this.publicKeys.get(user.id);
      if (publicKey == null) {
        continue;
      }

      const encryptedKey = await this.encryptService.encapsulateKeyUnsigned(providerKey, publicKey);
      if (encryptedKey.encryptedString == null) {
        throw new Error("Key not found.");
      }
      userIdsWithKeys.push({ id: user.id, key: encryptedKey.encryptedString });
    }

    const request = new ProviderUserBulkConfirmRequest(userIdsWithKeys);
    const response = await this.apiService.postProviderUserBulkConfirm(this.providerId, request);
    return response.data;
  };

  static open(dialogService: DialogService, dialogConfig: DialogConfig<BulkConfirmDialogParams>) {
    return dialogService.open(BulkConfirmDialogComponent, dialogConfig);
  }
}
