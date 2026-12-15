import { AsyncPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { TableModule, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { ChangeKdfModule } from "../change-kdf/change-kdf.module";
import { KeyRotationComponent } from "../key-rotation/key-rotation.component";

import { AccountKeys, SecurityKeysComponentService } from "./security-keys-component.service";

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

  protected readonly showChangeKdf$ = this.securityKeysComponentService.showChangeKdf$;
  protected readonly showKeyRotation$ = this.securityKeysComponentService.showKeyRotation$;
  protected readonly accountKeys$ = this.securityKeysComponentService.accountKeys$;
  protected readonly keyTypes = KEY_TYPES;
}
