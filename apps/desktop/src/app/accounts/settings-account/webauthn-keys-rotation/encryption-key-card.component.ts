import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { combineLatest, map, of, switchMap } from "rxjs";

import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { DeviceTrustServiceAbstraction } from "@bitwarden/common/key-management/device-trust/abstractions/device-trust.service.abstraction";
import { KeyConnectorService } from "@bitwarden/common/key-management/key-connector/abstractions/key-connector.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import {
  ButtonModule,
  DialogService,
  SegmentedCardComponent,
  TypographyModule,
} from "@bitwarden/components";
import { KdfConfigService, KeyService } from "@bitwarden/key-management";
import { KeyRotationDialogComponent } from "@bitwarden/key-management-ui";
// eslint-disable-next-line no-restricted-imports
import { EncryptionType, KdfType } from "@bitwarden/legacy-crypto";
import { I18nPipe } from "@bitwarden/ui-common";

import { ChangeKdfDialogComponent } from "./change-kdf-dialog.component";

/**
 * Encryption key settings (KDF) and manual account encryption key rotation.
 *
 * Both flows re-authenticate inside the shared key-management dialogs: the KDF change through
 * ChangeKdfConfirmationComponent, key rotation through KeyRotationDialogComponent, which also logs the
 * account out everywhere once it succeeds.
 */
@Component({
  selector: "app-settings-webauthn-keys-rotation-encryption-key",
  templateUrl: "encryption-key-card.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, SegmentedCardComponent, TypographyModule, I18nPipe],
})
export class EncryptionKeyCardComponent {
  private readonly accountService = inject(AccountService);
  private readonly userDecryptionOptionsService = inject(UserDecryptionOptionsServiceAbstraction);
  private readonly keyConnectorService = inject(KeyConnectorService);
  private readonly deviceTrustService = inject(DeviceTrustServiceAbstraction);
  private readonly kdfConfigService = inject(KdfConfigService);
  private readonly dialogService = inject(DialogService);
  private readonly keyService = inject(KeyService);
  private readonly configService = inject(ConfigService);

  private readonly activeUserId$ = this.accountService.activeAccount$.pipe(
    map((account) => account?.id ?? null),
  );

  /** KDF settings derive the master key, so only master password users can change them. */
  protected readonly hasMasterPassword = toSignal(
    this.activeUserId$.pipe(
      switchMap((userId) =>
        userId == null
          ? of(false)
          : this.userDecryptionOptionsService.hasMasterPasswordById$(userId),
      ),
    ),
    { initialValue: false },
  );

  protected readonly kdfConfig = toSignal(
    this.activeUserId$.pipe(
      switchMap((userId) =>
        userId == null ? of(null) : this.kdfConfigService.getKdfConfig$(userId),
      ),
    ),
    { initialValue: null },
  );

  protected readonly kdfAlgorithmName = computed(() => {
    const config = this.kdfConfig();
    if (config == null) {
      return null;
    }
    return config.kdfType === KdfType.Argon2id ? "Argon2id" : "PBKDF2 SHA-256";
  });

  /**
   * The rotation dialog supports master password, Key Connector with a managing organization and
   * trusted device encryption users; anyone else has nothing to rotate with.
   */
  protected readonly hasRotatableUnlock = toSignal(
    this.activeUserId$.pipe(
      switchMap((userId) =>
        userId == null
          ? of(false)
          : combineLatest([
              this.userDecryptionOptionsService.hasMasterPasswordById$(userId),
              this.keyConnectorService.getUsesKeyConnector(userId),
              this.keyConnectorService.getManagingOrganization(userId),
              this.deviceTrustService.supportsDeviceTrustByUserId$(userId),
            ]).pipe(
              map(
                ([hasMasterPassword, usesKeyConnector, managingOrganization, usesTde]) =>
                  hasMasterPassword ||
                  (usesKeyConnector && managingOrganization != null) ||
                  usesTde,
              ),
            ),
      ),
    ),
    { initialValue: false },
  );

  /**
   * Mirrors web's `UserKeyRotationService.shouldUseSdkKeyRotation$` (apps/web key-rotation): SDK key
   * rotation always rotates to v2 encryption, so a v2 user always uses it. A v1 user uses it only
   * when `force-upgrade-v2-encryption` is on; otherwise a manual rotation must keep the user on v1.
   */
  private readonly useSdkKeyRotation = toSignal(
    this.activeUserId$.pipe(
      switchMap((userId) =>
        userId == null
          ? of(false)
          : combineLatest([
              this.keyService.userKey$(userId),
              this.configService.getFeatureFlag$(FeatureFlag.ForceUpgradeV2Encryption),
            ]).pipe(
              map(([userKey, forceUpgradeV2]) => {
                if (userKey == null) {
                  return false;
                }
                const isV1User = userKey.inner().type === EncryptionType.AesCbc256_HmacSha256_B64;
                return !isV1User || forceUpgradeV2;
              }),
            ),
      ),
    ),
    { initialValue: false },
  );

  /**
   * Same as web's `SecurityKeysComponentService.showKeyRotation$`: a supported unlock method and
   * SDK key rotation. Where this is false the Rotate key button stays disabled with an explanation.
   */
  protected readonly rotationEnabled = computed(
    () => this.hasRotatableUnlock() && this.useSdkKeyRotation(),
  );

  readonly available = computed(() => this.hasMasterPassword() || this.hasRotatableUnlock());

  protected openChangeKdf(): void {
    const kdfConfig = this.kdfConfig();
    if (kdfConfig == null) {
      return;
    }
    ChangeKdfDialogComponent.open(this.dialogService, { kdfConfig });
  }

  protected openRotateKey(): void {
    if (!this.rotationEnabled()) {
      return;
    }
    KeyRotationDialogComponent.open(this.dialogService);
  }
}
