import { firstValueFrom } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptionType } from "@bitwarden/legacy-crypto";
import { LogService } from "@bitwarden/logging";
import { LockService, LockSource, UnlockMethod, UnlockService } from "@bitwarden/unlock";
import { UserKeyRotationServiceAbstraction } from "@bitwarden/user-crypto-management";

import { assertNonNullish } from "../../../auth/utils";
import { FeatureFlag } from "../../../enums/feature-flag.enum";
import { ConfigService } from "../../../platform/abstractions/config/config.service";
import { SdkService } from "../../../platform/abstractions/sdk/sdk.service";
import { SyncService } from "../../../platform/sync";
import { UserId } from "../../../types/guid";
import { CipherService } from "../../../vault/abstractions/cipher.service";
import { CipherView } from "../../../vault/models/view/cipher.view";
import { MasterPasswordServiceAbstraction } from "../../master-password/abstractions/master-password.service.abstraction";
import { withPasswordManagerSdk } from "../../utils";

import { EncryptedMigration, MigrationRequirement } from "./encrypted-migration";

/**
 * Migrates users that are on v1 encryption to v2 encryption by performing
 * a key rotation.
 */
export class V2KeyRotationMigration implements EncryptedMigration {
  constructor(
    private readonly keyService: KeyService,
    private readonly userKeyRotationService: UserKeyRotationServiceAbstraction,
    private readonly masterPasswordService: MasterPasswordServiceAbstraction,
    private readonly syncService: SyncService,
    private readonly configService: ConfigService,
    private readonly logService: LogService,
    private readonly cipherService: CipherService,
    private readonly sdkService: SdkService,
    private readonly unlockService: UnlockService,
    private readonly lockService: LockService,
  ) {}

  async needsMigration(userId: UserId): Promise<MigrationRequirement> {
    assertNonNullish(userId, "userId");
    if (!(await this.configService.getFeatureFlag(FeatureFlag.ForceUpgradeV2Encryption))) {
      return "noMigrationNeeded";
    }

    if (!(await this.userKeyIsV1(userId))) {
      return "noMigrationNeeded";
    }

    if (!(await this.userHasPermissionToMigrate(userId))) {
      this.logService.info(
        `[V2KeyRotationMigration] User ${userId} is inside the v2 migration grace period. Skipping.`,
      );
      return "noMigrationNeeded";
    }

    // Sync first so a rotation already performed on another client is reflected
    // here before we prompt the user.
    await this.syncService.fullSync(false);

    if (await this.userHasV1Attachments(userId)) {
      this.logService.info(`[V2KeyRotationMigration] User ${userId} has v1 attachments. Skipping.`);
      return "noMigrationNeeded";
    }

    if (await this.userHasCorruptedPrivateKey(userId)) {
      this.logService.info(
        `[V2KeyRotationMigration] User ${userId} has a missing or corrupted private key. Skipping.`,
      );
      return "noMigrationNeeded";
    }

    if (await this.userHasCorruptCiphers(userId)) {
      this.logService.info(
        `[V2KeyRotationMigration] User ${userId} has corrupt ciphers that cannot be decrypted. Skipping.`,
      );
      return "noMigrationNeeded";
    }

    if (!(await this.userKeyIsV1(userId))) {
      this.logService.info(
        `[V2KeyRotationMigration] After syncing, user ${userId} is already on v2. Skipping.`,
      );
      return "noMigrationNeeded";
    }

    // -- Temporary blocks that will be resolved before release:
    if (!(await this.masterPasswordService.userHasMasterPassword(userId))) {
      // KC / TDE not supported in initial PR
      return "noMigrationNeeded";
    }

    // Currently not supported for users that have account recovery enabled
    if (await this.userEnrolledInAccountRecovery(userId)) {
      this.logService.info(
        `[V2KeyRotationMigration] User ${userId} is enrolled in account recovery. Skipping.`,
      );
      return "noMigrationNeeded";
    }

    // Currently not supported for users that have emergency access enabled
    if (await this.userHasGrantedEmergencyAccess(userId)) {
      this.logService.info(
        `[V2KeyRotationMigration] User ${userId} has granted emergency access. Skipping.`,
      );
      return "noMigrationNeeded";
    }

    return "needsMigrationWithMasterPassword";
  }

  async runMigrations(userId: UserId, masterPassword: string | null): Promise<void> {
    assertNonNullish(userId, "userId");

    this.logService.info(`[V2KeyRotationMigration] Rotating user key for user ${userId}`);

    if (await this.masterPasswordService.userHasMasterPassword(userId)) {
      assertNonNullish(masterPassword, "masterPassword");
      const success = await this.userKeyRotationService.rotateUserKey(
        { Password: { password: masterPassword! } },
        "CreateIfNeeded",
        userId,
      );
      if (!success) {
        throw new Error("[V2KeyRotationMigration] Rotation aborted by user trust prompt.");
      }
    } else {
      throw new Error(
        "[V2KeyRotationMigration] Rotation for users without master passwords is not currently supported.",
      );
    }

    await this.rekeyAfterRotation(userId);

    this.logService.info(
      `[V2KeyRotationMigration] Performing full sync after v2 upgrade for user ${userId}`,
    );
    await this.syncService.fullSync(true);
  }

  /**
   * The rotation writes the new user key and account cryptographic state to state, but the user's
   * SDK client, and the keys derived from the user key (auto-unlock, biometrics), still hold the
   * old one. Unlocking again with the new key as a key rotation re-keys the client and brings them
   * in line.
   *
   * The user is already unlocked, so the unlock is reported as a key rotation: listeners that
   * finish an unlock (the lock screen) must not run a second time, while the shared unlock peer
   * and the client's other context still receive the new key.
   *
   * State already holds the new key, so if that fails the user is locked rather than left with a
   * client that encrypts with the retired key.
   */
  private async rekeyAfterRotation(userId: UserId): Promise<void> {
    try {
      const newUserKey = await firstValueFrom(this.keyService.userKey$(userId));
      assertNonNullish(newUserKey, "newUserKey");
      await this.unlockService.unlockWithDecryptedUserKey(
        userId,
        newUserKey,
        UnlockMethod.KeyRotation,
      );
    } catch (e) {
      this.logService.error(
        `[V2KeyRotationMigration] Failed to apply the rotated user key for user ${userId}. Locking.`,
        e,
      );
      try {
        await this.lockService.lock(userId, LockSource.Manual);
      } catch (lockError) {
        this.logService.error(`[V2KeyRotationMigration] Failed to lock user ${userId}.`, lockError);
      }
      throw e;
    }
  }

  private async userKeyIsV1(userId: UserId): Promise<boolean> {
    const userKey = await firstValueFrom(this.keyService.userKey$(userId));
    if (userKey == null) {
      throw new Error(`[V2KeyRotationMigration] No user key found for user ${userId}`);
    }
    return userKey.inner().type === EncryptionType.AesCbc256_HmacSha256_B64;
  }

  /**
   * Returns whether the grace period before the user is prompted has elapsed.
   *
   * The first call arms the grace period: the SDK stores the current timestamp and reports that
   * the user must wait. The window therefore starts at the first call, not at login, so this must
   * only be called for users that are candidates for migration.
   */
  private async userHasPermissionToMigrate(userId: UserId): Promise<boolean> {
    return await withPasswordManagerSdk(userId, this.sdkService, async (sdk) => {
      const permission = await sdk.user_crypto_management().request_permission_to_migrate_to_v2();
      switch (permission) {
        case "Migrate":
          return true;
        case "Wait":
          return false;
        default: {
          const _exhaustive: never = permission;
          throw new Error(
            `[V2KeyRotationMigration] Unhandled migration permission: ${_exhaustive}`,
          );
        }
      }
    });
  }

  private async userEnrolledInAccountRecovery(userId: UserId): Promise<boolean> {
    return await withPasswordManagerSdk(userId, this.sdkService, async (sdk) => {
      const organizationV1Memberships = await sdk
        .user_crypto_management()
        .get_untrusted_organization_public_keys("CreateIfNeeded");
      return organizationV1Memberships.length > 0;
    });
  }

  private async userHasGrantedEmergencyAccess(userId: UserId): Promise<boolean> {
    return await withPasswordManagerSdk(userId, this.sdkService, async (sdk) => {
      const emergencyAccessV1Memberships = await sdk
        .user_crypto_management()
        .get_untrusted_emergency_access_public_keys();
      return emergencyAccessV1Memberships.length > 0;
    });
  }

  private async userHasCorruptedPrivateKey(userId: UserId): Promise<boolean> {
    return await withPasswordManagerSdk(userId, this.sdkService, async (sdk) => {
      return await sdk.user_crypto_management().should_regenerate_public_key_encryption_key_pair();
    });
  }

  private async userHasV1Attachments(userId: UserId): Promise<boolean> {
    const ciphers = await firstValueFrom(this.cipherService.cipherViews$(userId));
    return (
      ciphers != null &&
      ciphers
        .filter((c: CipherView) => c.isUserOwnedCipher)
        .some((c: CipherView) => c.hasOldAttachments)
    );
  }

  private async userHasCorruptCiphers(userId: UserId): Promise<boolean> {
    // Force the decryption of ciphers in case they are not decrypted otherwise, and discard the result.
    // Otherwise, the failedToDecryptCiphers may block forever.
    await firstValueFrom(this.cipherService.cipherViews$(userId));
    const ciphers = await firstValueFrom(this.cipherService.failedToDecryptCiphers$(userId));
    return ciphers != null && ciphers.length > 0;
  }
}
