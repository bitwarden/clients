import { AsyncPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { ChangeKdfModule } from "../change-kdf/change-kdf.module";
import { KeyRotationComponent } from "../key-rotation/key-rotation.component";

import { KeyTablesComponent } from "./key-tables.component";
import { KeysInfoService } from "./keys-info.service";
import { SecurityKeysComponentService } from "./security-keys-component.service";

/**
 * The master password security, key rotation and keys sections of the keys page.
 */
@Component({
  selector: "key-management-security-keys-settings",
  templateUrl: "security-keys-settings.component.html",
  imports: [AsyncPipe, ChangeKdfModule, KeyRotationComponent, KeyTablesComponent],
  providers: [SecurityKeysComponentService],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecurityKeysSettingsComponent {
  private readonly securityKeysComponentService = inject(SecurityKeysComponentService);

  protected readonly showChangeKdf$ = this.securityKeysComponentService.showChangeKdf$;
  protected readonly showKeyRotation$ = this.securityKeysComponentService.showKeyRotation$;
  protected readonly userKeys$ = inject(KeysInfoService).userKeys$;
}
