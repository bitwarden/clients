import { Component, inject } from "@angular/core";
import { firstValueFrom, map } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DialogService } from "@bitwarden/components";

import { ChangeKdfModule } from "../../../key-management/change-kdf/change-kdf.module";
import { KeyRotationComponent } from "../../../key-management/key-rotation/key-rotation.component";
import {
  AccountKeys,
  SecurityKeysComponentService,
} from "../../../key-management/services/security-keys-component.service";
import { SharedModule } from "../../../shared";

import { ApiKeyComponent } from "./api-key.component";

/**
 * A table on the keys page: its title, its rows and the description below it.
 */
interface KeyTypeTable {
  title: string;
  description: string;
  keys: keyof AccountKeys;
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

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "security-keys.component.html",
  imports: [SharedModule, ChangeKdfModule, KeyRotationComponent],
  providers: [SecurityKeysComponentService],
})
export class SecurityKeysComponent {
  private readonly accountService = inject(AccountService);
  private readonly apiService = inject(ApiService);
  private readonly dialogService = inject(DialogService);
  private readonly securityKeysComponentService = inject(SecurityKeysComponentService);

  protected readonly showChangeKdf$ = this.securityKeysComponentService.showChangeKdf$;
  protected readonly showKeyRotation$ = this.securityKeysComponentService.showKeyRotation$;
  protected readonly accountKeys$ = this.securityKeysComponentService.accountKeys$;
  protected readonly keyTypes = KEY_TYPES;

  async viewUserApiKey() {
    const entityId = await firstValueFrom(
      this.accountService.activeAccount$.pipe(map((a) => a?.id)),
    );

    if (!entityId) {
      throw new Error("Active account not found");
    }

    await ApiKeyComponent.open(this.dialogService, {
      data: {
        keyType: "user",
        entityId: entityId,
        postKey: this.apiService.postUserApiKey.bind(this.apiService),
        scope: "api",
        grantType: "client_credentials",
        apiKeyTitle: "apiKey",
        apiKeyWarning: "userApiKeyWarning",
        apiKeyDescription: "userApiKeyDesc",
      },
    });
  }

  async rotateUserApiKey() {
    const entityId = await firstValueFrom(
      this.accountService.activeAccount$.pipe(map((a) => a?.id)),
    );

    if (!entityId) {
      throw new Error("Active account not found");
    }

    await ApiKeyComponent.open(this.dialogService, {
      data: {
        keyType: "user",
        isRotation: true,
        entityId: entityId,
        postKey: this.apiService.postUserRotateApiKey.bind(this.apiService),
        scope: "api",
        grantType: "client_credentials",
        apiKeyTitle: "apiKey",
        apiKeyWarning: "userApiKeyWarning",
        apiKeyDescription: "apiKeyRotateDesc",
      },
    });
  }
}
