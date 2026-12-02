import { firstValueFrom } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { CipherEncryptionService } from "@bitwarden/common/vault/abstractions/cipher-encryption.service";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { DialogService } from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
import { CipherDecryptionReport, UndecryptableField } from "@bitwarden/sdk-internal";

import { LogRecorder } from "../log-recorder";

import { RecoveryStep, RecoveryWorkingData, RepairedItem } from "./recovery-step";
import { errorMessage, ownership } from "./step-utils";

/**
 * Identifies the key a cipher's data is encrypted under: the user key for personal items, or the
 * organization's key for organization items.
 */
function keyScope(cipher: Cipher): string {
  return cipher.organizationId ?? "personal";
}

/** A partly corrupted item whose corrupted fields Repair removes, keeping everything else. */
type FieldRepair = { cipher: Cipher; report: CipherDecryptionReport };

/** Formats a corrupted field for the log: its path plus position, for example `fields.value[2]`. */
function fieldPath(field: UndecryptableField): string {
  return field.index != null ? `${field.field}[${field.index}]` : field.field;
}

/** Counts per ownership bucket, used for the summary lines in the diagnostic log. */
type OwnershipCounts = { personal: number; organization: number };

function countByOwnership(ciphers: Cipher[]): OwnershipCounts {
  const numberOfOrganizationCiphers = ciphers.filter((c) => c.organizationId != null).length;
  const numberOfPersonalCiphers = ciphers.length - numberOfOrganizationCiphers;

  return { personal: numberOfPersonalCiphers, organization: numberOfOrganizationCiphers };
}

/**
 * Finds vault items that fail to decrypt. Repair does two things, kept separate below:
 *
 * - Field repair: partly corrupted items whose corrupted fields can be removed have just those
 *   fields removed. This uses the SDK's field report, which doesn't depend on the strict flag.
 * - Deletion: every other item that fails to decrypt is deleted, with the per-key safeguard and
 *   permission checks. Items handled by field repair are never deleted.
 */
export class CipherStep implements RecoveryStep {
  title = "recoveryStepCipherTitle";
  message?: string;
  /** Kept for the diagnostics run that follows a repair, so the page can link to the items. */
  repairedItems: RepairedItem[] = [];
  /** Set by a repair so the next diagnostics run keeps `repairedItems`; any later run clears them. */
  private keepRepairedItems = false;

  private undecryptableCiphers: Cipher[] = [];
  private decryptableCiphers: Cipher[] = [];
  /** Undecryptable ciphers that are safe to offer for deletion. */
  private deletableCiphers: Cipher[] = [];
  private fieldRepairs: FieldRepair[] = [];

  constructor(
    private apiService: ApiService,
    private cipherService: CipherEncryptionService,
    private dialogService: DialogService,
    private keyService: KeyService,
    private i18nService: I18nService,
  ) {}

  async runDiagnostics(workingData: RecoveryWorkingData, logger: LogRecorder): Promise<boolean> {
    this.undecryptableCiphers = [];
    this.decryptableCiphers = [];
    this.deletableCiphers = [];
    this.fieldRepairs = [];
    if (!this.keepRepairedItems) {
      this.repairedItems = [];
    }
    this.keepRepairedItems = false;
    this.message = undefined;
    workingData.decryptedCiphers = null;
    workingData.partlyCorruptedCipherIds = new Set();
    workingData.fieldsRemovedCipherIds = new Set();

    if (!workingData.userId) {
      logger.record("Missing user ID");
      return false;
    }

    const { checkable, skipped } = await this.filterByOrgKeyAvailability(
      workingData.ciphers,
      workingData.userId,
    );
    for (const cipher of skipped) {
      logger.record(
        `Cipher ID ${cipher.id} (${ownership(cipher)}) was skipped: no key is available for the organization`,
      );
    }

    // Decrypt through the same service and method the vault uses for full decryption. The vault
    // list can show more items as failed than this step flags; see the data-recovery README.
    const allFailures = await this.decryptAndCollectFailures(checkable, workingData, logger);
    // Items whose corrupted fields can be removed are repaired that way, so they are left out of
    // the deletion checks below. With the strict flag off they decrypt and aren't failures anyway.
    await this.findFieldRepairs(checkable, workingData, logger);
    const fieldRepairCipherIds = new Set(this.fieldRepairs.map((r) => r.cipher.id));
    const failures = allFailures.filter((c) => !fieldRepairCipherIds.has(c.id));
    this.decryptableCiphers = checkable.filter((c) => !failures.includes(c));
    const keysWithDecryptableItems = new Set(this.decryptableCiphers.map(keyScope));

    for (const cipher of failures) {
      const cipherKeyState = cipher.key != null ? "present" : "absent";
      const itemType = cipher.type != null ? cipher.type : "unknown";
      const fido2CredentialsPresent = cipher.login?.fido2Credentials != null ? "present" : "absent";
      logger.record(
        `Cipher ID ${cipher.id} (${ownership(cipher)}) was undecryptable (cipher key ${cipherKeyState}, item type ${itemType}, FIDO2 credentials ${fido2CredentialsPresent})`,
      );
      this.undecryptableCiphers.push(cipher);

      // When every item under a key fails, the key itself (or this device's copy of it) is the likely problem.
      // This is separate from the org key availability check above:
      // that key is present here, but may still be the cause of the failure.
      const otherItemsWithSameKeyDecrypt = keysWithDecryptableItems.has(keyScope(cipher));
      const hasDeletePermission =
        cipher.organizationId == null || cipher.permissions?.delete === true;

      if (otherItemsWithSameKeyDecrypt && hasDeletePermission) {
        this.deletableCiphers.push(cipher);
      } else {
        logger.record(
          `Cipher ID ${cipher.id} (${ownership(cipher)}) cannot be deleted (other items encrypted with the same key decrypt: ${otherItemsWithSameKeyDecrypt}, delete permission: ${hasDeletePermission})`,
        );
      }
    }

    this.logSummary(logger, skipped);

    this.updateMessage();

    return this.undecryptableCiphers.length === 0 && this.fieldRepairs.length === 0;
  }

  /**
   * Finds partly corrupted items whose corrupted fields can be removed. Other partly corrupted
   * items are only logged here; if they fail to decrypt, the deletion checks handle them.
   */
  private async findFieldRepairs(
    ciphers: Cipher[],
    workingData: RecoveryWorkingData,
    logger: LogRecorder,
  ): Promise<void> {
    if (ciphers.length === 0) {
      return;
    }

    let reports: CipherDecryptionReport[];
    try {
      reports = await this.cipherService.inspectDecryption(ciphers, workingData.userId!);
    } catch (error) {
      logger.record(`Vault item inspection could not run: ${errorMessage(error)}`);
      throw new Error(`Vault item inspection could not run: ${errorMessage(error)}`);
    }

    for (const [index, cipher] of ciphers.entries()) {
      const report = reports[index];
      if (report.status !== "partiallyDecryptable") {
        continue;
      }
      workingData.partlyCorruptedCipherIds.add(cipher.id);
      const fields = report.undecryptableFields
        .map((f) => `${fieldPath(f)} (${f.error}${f.removable ? "" : ", not removable"})`)
        .join(", ");
      logger.record(`Cipher ID ${cipher.id} (${ownership(cipher)}) is partly corrupted: ${fields}`);

      const canEdit = cipher.organizationId == null || cipher.edit === true;
      if (report.fieldsRemovable && canEdit) {
        this.fieldRepairs.push({ cipher, report });
      } else {
        logger.record(
          `Cipher ID ${cipher.id} (${ownership(cipher)}) can't have its corrupted fields removed (fields removable: ${report.fieldsRemovable}, edit permission: ${canEdit})`,
        );
      }
    }
    logger.record(
      `Found ${this.fieldRepairs.length} ciphers whose corrupted fields can be removed`,
    );
  }

  /** Tells the user what Repair will do in this step, and what it can't fix. */
  private updateMessage() {
    const parts: string[] = [];
    if (this.fieldRepairs.length > 0) {
      parts.push(
        this.i18nService.t("recoveryCiphersFieldsWillBeRemoved", this.fieldRepairs.length),
      );
    }
    if (this.deletableCiphers.length > 0) {
      parts.push(this.i18nService.t("recoveryCiphersWillBeDeleted", this.deletableCiphers.length));
    }
    const notDeletableOrgCount = this.notDeletableOrgCiphers().length;
    if (notDeletableOrgCount > 0) {
      parts.push(this.i18nService.t("recoveryOrgItemsContactSupport", notDeletableOrgCount));
    }
    this.message = parts.length > 0 ? parts.join(" ") : undefined;
  }

  private notDeletableOrgCiphers(): Cipher[] {
    return this.undecryptableCiphers.filter(
      (c) => c.organizationId != null && !this.deletableCiphers.includes(c),
    );
  }

  /**
   * Mirrors the vault's `excludeCiphersMissingOrgKey` (`DefaultCipherService`): organization
   * ciphers whose organization key is not available are not decrypted at all, so they are neither
   * healthy nor corrupt. When no organization keys are loaded, nothing is excluded.
   */
  private async filterByOrgKeyAvailability(
    ciphers: Cipher[],
    userId: NonNullable<RecoveryWorkingData["userId"]>,
  ): Promise<{ checkable: Cipher[]; skipped: Cipher[] }> {
    const orgKeys = (await firstValueFrom(this.keyService.cipherDecryptionKeys$(userId)))?.orgKeys;
    if (orgKeys == null) {
      return { checkable: ciphers, skipped: [] };
    }

    const checkable: Cipher[] = [];
    const skipped: Cipher[] = [];
    for (const cipher of ciphers) {
      if (
        cipher.organizationId == null ||
        orgKeys[cipher.organizationId as OrganizationId] != null
      ) {
        checkable.push(cipher);
      } else {
        skipped.push(cipher);
      }
    }
    return { checkable, skipped };
  }

  /**
   * Returns the encrypted ciphers that failed to decrypt. `decryptManyLegacy` reports failures as
   * placeholder views, so they are mapped back to the encrypted ciphers by ID to keep the key,
   * type and permission details this step needs.
   *
   * The views that did decrypt are stored in `workingData.decryptedCiphers` for later steps. It
   * stays `null` if decryption can't run.
   */
  private async decryptAndCollectFailures(
    ciphers: Cipher[],
    workingData: RecoveryWorkingData,
    logger: LogRecorder,
  ): Promise<Cipher[]> {
    if (ciphers.length === 0) {
      workingData.decryptedCiphers = [];
      return [];
    }

    try {
      const [decryptedViews, failedViews] = await this.cipherService.decryptManyLegacy(
        ciphers,
        workingData.userId!,
      );
      workingData.decryptedCiphers = decryptedViews;
      const failedIds = new Set(failedViews.map((view) => view.id));
      return ciphers.filter((c) => failedIds.has(c.id));
    } catch (error) {
      // The whole batch failed (e.g. no SDK client for the user), so no per-item result exists.
      logger.record(`Vault item decryption could not run: ${errorMessage(error)}`);
      throw new Error(`Vault item decryption could not run: ${errorMessage(error)}`);
    }
  }

  private logSummary(logger: LogRecorder, skipped: Cipher[]) {
    const corrupt = countByOwnership(this.undecryptableCiphers);
    const healthy = countByOwnership(this.decryptableCiphers);
    const skippedCounts = countByOwnership(skipped);

    logger.record(
      `Personal items: ${corrupt.personal} undecryptable, ${healthy.personal} decryptable`,
    );
    logger.record(
      `Organization items: ${corrupt.organization} undecryptable, ${healthy.organization} decryptable, ${skippedCounts.organization} skipped (organization key unavailable)`,
    );
    logger.record(`Found ${this.undecryptableCiphers.length} undecryptable ciphers`);
    logger.record(`Found ${this.decryptableCiphers.length} decryptable ciphers`);
  }

  canRecover(workingData: RecoveryWorkingData): boolean {
    // Deletable ciphers already exclude any key whose items all fail to decrypt.
    return this.deletableCiphers.length > 0 || this.fieldRepairs.length > 0;
  }

  async runRecovery(workingData: RecoveryWorkingData, logger: LogRecorder): Promise<void> {
    // Recovery removes corrupted fields where it can, and deletes the broken ciphers the user is
    // allowed to delete.
    if (this.deletableCiphers.length === 0 && this.fieldRepairs.length === 0) {
      logger.record("No undecryptable ciphers to recover");
      return;
    }

    const counts = countByOwnership(this.deletableCiphers);
    const notDeletableCount = this.undecryptableCiphers.length - this.deletableCiphers.length;
    const notDeletableOrgCount = this.notDeletableOrgCiphers().length;
    logger.record(
      `Showing confirmation dialog for ${this.deletableCiphers.length} ciphers (${counts.personal} personal, ${counts.organization} organization); ${notDeletableCount} undecryptable ciphers will be left unchanged`,
    );

    // The counts describe what will be deleted. Undecryptable organization items that can't be
    // deleted are called out separately so the dialog doesn't under-report what diagnostics found.
    const content =
      notDeletableOrgCount > 0
        ? {
            key: "recoveryDeleteCiphersWithUndeletableDesc",
            placeholders: [this.deletableCiphers.length, notDeletableOrgCount],
          }
        : {
            key: "recoveryDeleteCiphersCountDesc",
            placeholders: [this.deletableCiphers.length],
          };

    const repairsFields = this.fieldRepairs.length > 0;
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: repairsFields ? "recoveryRepairCiphersTitle" : "recoveryDeleteCiphersTitle" },
      content: repairsFields ? this.fieldRepairContent(content, notDeletableOrgCount) : content,
      acceptButtonText: { key: "ok" },
      cancelButtonText: { key: "cancel" },
      type: "danger",
    });

    if (!confirmed) {
      logger.record("User cancelled cipher deletion");
      throw new Error("Cipher recovery cancelled by user");
    }

    const failedRemovals = await this.removeFields(workingData, logger);

    if (this.deletableCiphers.length > 0) {
      logger.record(`Deleting ${this.deletableCiphers.length} ciphers`);
    }

    // Attempt every deletion so one failure doesn't leave the rest behind.
    let failedCount = 0;
    for (const cipher of this.deletableCiphers) {
      try {
        await this.apiService.deleteCipher(cipher.id);
        logger.record(`Deleted cipher ${cipher.id} (${ownership(cipher)})`);
      } catch (error) {
        failedCount++;
        logger.record(
          `Failed to delete cipher ${cipher.id} (${ownership(cipher)}): ${errorMessage(error)}`,
        );
      }
    }

    if (failedCount > 0) {
      throw new Error(`Failed to delete ${failedCount} of ${this.deletableCiphers.length} ciphers`);
    }

    if (failedRemovals > 0) {
      throw new Error(
        `Failed to remove fields from ${failedRemovals} of ${this.fieldRepairs.length} ciphers`,
      );
    }

    if (this.deletableCiphers.length > 0) {
      logger.record(`Successfully deleted ${this.deletableCiphers.length} ciphers`);
    }
  }

  /**
   * The confirmation text when Repair also removes fields: the removal sentence, then the same
   * deletion text the delete-only dialog shows. When nothing is deleted, only organization items
   * that can't be deleted are mentioned, so the dialog still doesn't under-report.
   */
  private fieldRepairContent(
    deletion: { key: string; placeholders: number[] },
    notDeletableOrgCount: number,
  ): string {
    const parts = [this.i18nService.t("recoveryRemoveFieldsDesc", this.fieldRepairs.length)];
    if (this.deletableCiphers.length > 0) {
      const [count, undeletable] = deletion.placeholders;
      parts.push(
        undeletable == null
          ? this.i18nService.t(deletion.key, count)
          : this.i18nService.t(deletion.key, count, undeletable),
      );
    } else if (notDeletableOrgCount > 0) {
      parts.push(this.i18nService.t("recoveryOrgItemsContactSupport", notDeletableOrgCount));
    }
    return parts.join(" ");
  }

  /**
   * Removes the corrupted fields of each item in `fieldRepairs`, keeping everything else. Attempts
   * every item and returns the number of failures. A revision conflict counts as one: the server
   * rejects the update if the item changed after diagnostics ran.
   */
  private async removeFields(workingData: RecoveryWorkingData, logger: LogRecorder) {
    this.repairedItems = [];
    this.keepRepairedItems = true;
    let failed = 0;
    for (const { cipher, report } of this.fieldRepairs) {
      const fields = report.undecryptableFields.map(fieldPath).join(", ");
      try {
        const saved = await this.cipherService.removeUndecryptableFields(
          cipher,
          this.i18nService.t("recoveredItemName"),
          workingData.userId!,
        );
        workingData.fieldsRemovedCipherIds.add(cipher.id);
        this.repairedItems.push({
          id: cipher.id,
          name: await this.displayName(saved, workingData),
        });
        logger.record(`Removed fields ${fields} from cipher ${cipher.id} (${ownership(cipher)})`);
      } catch (error) {
        failed++;
        logger.record(
          `Failed to remove fields ${fields} from cipher ${cipher.id} (${ownership(cipher)}): ${errorMessage(error)}`,
        );
      }
    }
    return failed;
  }

  /** The repaired item's name, for the link only. Falls back to its ID if it can't be read. */
  private async displayName(saved: Cipher, workingData: RecoveryWorkingData): Promise<string> {
    try {
      const view = await this.cipherService.decrypt(saved, workingData.userId!);
      return view?.name || saved.id;
    } catch {
      return saved.id;
    }
  }
}
