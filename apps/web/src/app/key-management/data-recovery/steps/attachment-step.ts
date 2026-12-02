import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherEncryptionService } from "@bitwarden/common/vault/abstractions/cipher-encryption.service";
import { CipherSdkService } from "@bitwarden/common/vault/abstractions/cipher-sdk.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DialogService } from "@bitwarden/components";
import { isCipherGetAttachmentDownloadUrlError } from "@bitwarden/sdk-internal";

import { LogRecorder } from "../log-recorder";

import { RecoveryStep, RecoveryWorkingData } from "./recovery-step";
import { errorMessage, ownership } from "./step-utils";

/** An attachment together with the vault item that holds it. */
type CipherAttachmentPair = {
  /** The encrypted item, which carries the ownership and permission details. */
  cipher: Cipher;
  /** The attachment as decrypted during diagnostics. Repairs decrypt the item again. */
  attachment: AttachmentView;
};

/** The group of the class comment's table an attachment falls into. */
const Diagnosis = Object.freeze({
  Healthy: "healthy",
  Unchecked: "unchecked",
  NameLost: "nameLost",
  Unrecoverable: "unrecoverable",
  NeedsUpgrade: "needsUpgrade",
} as const);
type Diagnosis = (typeof Diagnosis)[keyof typeof Diagnosis];

/**
 * Above this size a failed decryption isn't trusted to mean broken contents. The decryption
 * service hides the SDK's error, so running out of memory on a large file looks the same as a
 * failed decryption, and that must not lead to deleting the file.
 */
const MAX_BYTES_TO_JUDGE_UNRECOVERABLE = 100 * 1024 * 1024;

function label(pair: CipherAttachmentPair): string {
  return `Attachment ${pair.attachment.id} on cipher ${pair.cipher.id} (${ownership(pair.cipher)})`;
}

/** Renaming saves the item, which needs write access. */
function canEdit(cipher: Cipher): boolean {
  return cipher.organizationId == null || cipher.edit;
}

/**
 * Mirrors the server: deleting an attachment needs both write access and delete permission.
 * Upgrading deletes the old attachment too, so it needs the same.
 */
function canDelete(cipher: Cipher): boolean {
  return cipher.organizationId == null || (cipher.edit && cipher.permissions?.delete === true);
}

/**
 * Checks the attachments of every item in `decryptedCiphers` and repairs what it can. See the
 * data-recovery README for how this step relates to the cipher step and the vault.
 *
 * Contents are encrypted with the attachment key, or with the item key for legacy attachments, so
 * a broken attachment key always means unreadable contents. The first matching row applies:
 *
 * | File name | Attachment key  | Contents        | Group           | Repair                     |
 * |-----------|-----------------|-----------------|-----------------|----------------------------|
 * | any       | any             | not checked     | `unchecked`     | none, reported only        |
 * | broken    | ok, or legacy   | decrypt         | `nameLost`      | rename                     |
 * | any       | broken          | can't decrypt   | `unrecoverable` | delete, after confirmation |
 * | any       | ok, or legacy   | don't decrypt   | `unrecoverable` | delete, after confirmation |
 * | ok        | legacy          | decrypt         | `needsUpgrade`  | upgrade to attachment key  |
 * | ok        | ok              | decrypt         | (healthy)       | none                       |
 *
 * "Not checked" means the file couldn't be downloaded, or it is too large for a failed
 * decryption to be trusted (see `MAX_BYTES_TO_JUDGE_UNRECOVERABLE`).
 *
 * Safety rules:
 * 1. An attachment is deleted only if its contents were downloaded and failed to decrypt. A failed
 *    download, a failed upgrade or a failed rename never leads to deletion.
 * 2. Repairs that keep the user's data (upgrade, rename) run without asking. Deletion always asks.
 * 3. Renaming keeps the attachment and its contents; only its name changes. It saves the whole
 *    item, so with strict decryption off any other field of the item that can't be decrypted is
 *    saved as empty.  
 * 4. Personal items can always be repaired. Organization items need edit access to rename, and
 *    edit access plus delete permission to upgrade or delete, matching the server. Otherwise the
 *    message tells the user to contact support.
 * 5. Items the cipher step repaired in this repair, which diagnostics couldn't check, are checked
 *    during the repair. Only renames and upgrades run then; deletion waits for the next run. The
 *    message announces this before Repair, since these renames and upgrades aren't shown otherwise.
 */
export class AttachmentStep implements RecoveryStep {
  title = "recoveryStepAttachmentTitle";
  message?: string;

  private unchecked: CipherAttachmentPair[] = [];
  private nameLost: CipherAttachmentPair[] = [];
  private unrecoverable: CipherAttachmentPair[] = [];
  private needsUpgrade: CipherAttachmentPair[] = [];
  /** IDs of items with corrupted fields of their own, from the cipher step. */
  private partlyCorruptedCipherIds = new Set<string>();
  /** IDs of items whose attachments diagnostics checked. */
  private checkedCipherIds = new Set<string>();
  /** IDs of items that have attachments, decryptable or not. */
  private cipherIdsWithAttachments = new Set<string>();

  constructor(
    private cipherService: CipherService,
    private cipherSdkService: CipherSdkService,
    private cipherEncryptionService: CipherEncryptionService,
    private dialogService: DialogService,
    private i18nService: I18nService,
  ) {}

  async runDiagnostics(workingData: RecoveryWorkingData, logger: LogRecorder): Promise<boolean> {
    this.unchecked = [];
    this.nameLost = [];
    this.unrecoverable = [];
    this.needsUpgrade = [];
    this.message = undefined;
    this.partlyCorruptedCipherIds = workingData.partlyCorruptedCipherIds;
    this.checkedCipherIds = new Set();
    this.cipherIdsWithAttachments = new Set(
      workingData.ciphers.filter((c) => (c.attachments?.length ?? 0) > 0).map((c) => c.id),
    );

    if (!workingData.userId) {
      logger.record("Missing user ID");
      return false;
    }

    if (workingData.decryptedCiphers == null) {
      logger.record("Vault items were not decrypted, so attachments could not be checked");
      this.message = this.i18nService.t("recoveryAttachmentsNotChecked");
      return false;
    }

    // 1. Pair every attachment with its encrypted item, which carries the ownership and
    //    permission details the repairs need.
    const encryptedById = new Map(workingData.ciphers.map((c) => [c.id, c]));
    const pairs: CipherAttachmentPair[] = [];
    for (const view of workingData.decryptedCiphers) {
      const cipher = encryptedById.get(view.id);
      if (cipher == null) {
        continue;
      }
      this.checkedCipherIds.add(cipher.id);
      for (const attachment of view.attachments ?? []) {
        pairs.push({ cipher, attachment });
      }
    }
    logger.record(`Checking ${pairs.length} attachments`);

    // 2. Sort each attachment into a group of the class comment's table. One at a time, so only
    //    one decrypted file is held in memory.
    for (const pair of pairs) {
      switch (await this.diagnose(pair, workingData.userId, logger)) {
        case Diagnosis.Unchecked:
          this.unchecked.push(pair);
          break;
        case Diagnosis.NameLost:
          this.nameLost.push(pair);
          break;
        case Diagnosis.Unrecoverable:
          this.unrecoverable.push(pair);
          break;
        case Diagnosis.NeedsUpgrade:
          this.needsUpgrade.push(pair);
          break;
        case Diagnosis.Healthy:
          break;
      }
    }

    // 3. Tell the user what Repair will do, and what it can't.
    this.logSummary(logger);
    this.updateMessage();

    return (
      this.nameLost.length === 0 &&
      this.unrecoverable.length === 0 &&
      this.needsUpgrade.length === 0
    );
  }

  /**
   * Downloads the attachment the same way the vault does, decrypts it, and places it in a group of
   * the class comment's table. Only a failed decryption of a file small enough to judge counts as
   * unrecoverable; anything else that goes wrong means it couldn't be checked. The decrypted
   * contents are discarded.
   */
  private async diagnose(
    pair: CipherAttachmentPair,
    userId: UserId,
    logger: LogRecorder,
  ): Promise<Diagnosis> {
    // The SDK flags a broken file name and a broken attachment key the same way, and with a
    // broken key the view has no key, like a legacy attachment. The content check below settles
    // it: decryption fails whenever the key is broken.
    const nameOrKeyBroken = pair.attachment.hasDecryptionError;
    if (nameOrKeyBroken) {
      logger.record(`${label(pair)} has an undecryptable file name or key`);
    }

    let encryptedContent: Uint8Array;
    try {
      encryptedContent = await this.fetchAttachmentData(pair, userId);
    } catch (error) {
      logger.record(`${label(pair)} could not be downloaded: ${errorMessage(error)}`);
      return Diagnosis.Unchecked;
    }

    try {
      await this.cipherEncryptionService.decryptAttachmentContent(
        pair.cipher,
        pair.attachment,
        encryptedContent,
        userId,
      );
    } catch (error) {
      // The service swallows the SDK error, so this is usually a generic "no elements" error.
      const size = Math.max(Number(pair.attachment.size) || 0, encryptedContent.byteLength);
      if (size > MAX_BYTES_TO_JUDGE_UNRECOVERABLE) {
        logger.record(
          `${label(pair)} failed to decrypt but is too large (${size} bytes) to treat as unrecoverable: ${errorMessage(error)}`,
        );
        return Diagnosis.Unchecked;
      }
      logger.record(`${label(pair)} has undecryptable contents: ${errorMessage(error)}`);
      return Diagnosis.Unrecoverable;
    }

    // The contents decrypt, so only the file name is broken and the attachment survives a rename.
    if (nameOrKeyBroken) {
      logger.record(`${label(pair)} has readable contents and can be renamed`);
      return Diagnosis.NameLost;
    }
    if (pair.attachment.key == null) {
      logger.record(`${label(pair)} uses old encryption`);
      return Diagnosis.NeedsUpgrade;
    }
    return Diagnosis.Healthy;
  }

  /** Downloads the attachment's encrypted contents the same way the vault does. */
  private async fetchAttachmentData(
    pair: CipherAttachmentPair,
    userId: UserId,
  ): Promise<Uint8Array> {
    const response = await fetch(await this.downloadUrl(pair, userId), { cache: "no-store" });
    if (response.status !== 200) {
      throw new Error(`HTTP ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  private async downloadUrl(pair: CipherAttachmentPair, userId: UserId): Promise<string> {
    if (pair.attachment.id == null) {
      throw new Error("the attachment has no ID");
    }

    try {
      return await this.cipherSdkService.getAttachmentDownloadUrl(
        pair.cipher.id as CipherId,
        pair.attachment.id,
        userId,
      );
    } catch (error) {
      // Older attachments have no download endpoint; the vault falls back to the stored URL.
      if (isCipherGetAttachmentDownloadUrlError(error) && error.variant === "NotFound") {
        if (pair.attachment.url == null) {
          throw new Error("the attachment has no download URL");
        }
        return pair.attachment.url;
      }
      throw new Error(`download URL could not be fetched: ${errorMessage(error)}`);
    }
  }

  private upgradable(): CipherAttachmentPair[] {
    return this.needsUpgrade.filter((pair) => canDelete(pair.cipher));
  }

  private deletable(): CipherAttachmentPair[] {
    return this.unrecoverable.filter(
      (pair) => pair.attachment.id != null && canDelete(pair.cipher),
    );
  }

  private notDeletable(): CipherAttachmentPair[] {
    const deletable = this.deletable();
    return this.unrecoverable.filter((pair) => !deletable.includes(pair));
  }

  private renamable(): CipherAttachmentPair[] {
    return this.nameLost.filter((pair) => canEdit(pair.cipher));
  }

  /** Attachments with an issue the user isn't allowed to repair. */
  private notActionable(): CipherAttachmentPair[] {
    return [
      ...this.needsUpgrade.filter((pair) => !canDelete(pair.cipher)),
      ...this.nameLost.filter((pair) => !canEdit(pair.cipher)),
      ...this.notDeletable(),
    ];
  }

  private logSummary(logger: LogRecorder) {
    const count = (pairs: CipherAttachmentPair[]) => {
      const organization = pairs.filter((pair) => pair.cipher.organizationId != null).length;
      return `${pairs.length} (${pairs.length - organization} personal, ${organization} organization)`;
    };
    logger.record(`Attachments that could not be checked: ${count(this.unchecked)}`);
    logger.record(`Attachments with a lost file name: ${count(this.nameLost)}`);
    logger.record(`Attachments that are unrecoverable: ${count(this.unrecoverable)}`);
    logger.record(`Attachments that need an upgrade: ${count(this.needsUpgrade)}`);
    logger.record(
      `Attachments that can't be repaired without permission: ${count(this.notActionable())}`,
    );
  }

  private updateMessage() {
    const notActionable = this.notActionable();
    const parts: string[] = [];
    if (this.needsUpgrade.length > 0) {
      parts.push(this.i18nService.t("recoveryAttachmentsOldEncryption", this.needsUpgrade.length));
    }
    if (this.nameLost.length > 0) {
      parts.push(this.i18nService.t("recoveryAttachmentsNameLost", this.nameLost.length));
    }
    if (this.unrecoverable.length > 0) {
      parts.push(this.i18nService.t("recoveryAttachmentsUnrecoverable", this.unrecoverable.length));
    }
    if (this.unchecked.length > 0) {
      parts.push(this.i18nService.t("recoveryAttachmentsUnchecked", this.unchecked.length));
    }
    // Repair renames and upgrades these without asking, so say so before the user starts it.
    const checkedAfterItemRepair = this.uncheckedCorruptedItems().length;
    if (checkedAfterItemRepair > 0) {
      parts.push(
        this.i18nService.t("recoveryAttachmentsCheckedAfterItemRepair", checkedAfterItemRepair),
      );
    }
    if (notActionable.length > 0) {
      parts.push(this.i18nService.t("recoveryOrgAttachmentsContactSupport", notActionable.length));
    }

    this.message = parts.length > 0 ? parts.join(" ") : undefined;
  }

  canRecover(workingData: RecoveryWorkingData): boolean {
    return (
      this.upgradable().length > 0 ||
      this.renamable().length > 0 ||
      this.deletable().length > 0 ||
      this.uncheckedRepairedItems(workingData.fieldsRemovedCipherIds).length > 0
    );
  }

  /**
   * Items the cipher step just repaired whose attachments diagnostics couldn't check. With strict
   * decryption on, an item with corrupted fields of its own doesn't decrypt, so its attachments
   * are only reachable once those fields are removed.
   */
  private uncheckedRepairedItems(fieldsRemovedCipherIds: Set<string>): string[] {
    return [...fieldsRemovedCipherIds].filter((id) => this.hasUncheckedAttachments(id));
  }

  /** Items with corrupted fields whose attachments can only be checked once those are removed. */
  private uncheckedCorruptedItems(): string[] {
    return [...this.partlyCorruptedCipherIds].filter((id) => this.hasUncheckedAttachments(id));
  }

  private hasUncheckedAttachments(cipherId: string): boolean {
    return this.cipherIdsWithAttachments.has(cipherId) && !this.checkedCipherIds.has(cipherId);
  }

  async runRecovery(workingData: RecoveryWorkingData, logger: LogRecorder): Promise<void> {
    if (!workingData.userId) {
      logger.record("Missing user ID");
      throw new Error("Missing user ID");
    }
    const userId = workingData.userId;

    const failedUpgrades = await this.upgrade(userId, logger);
    const failedRenames = await this.renameNameLost(userId, logger);
    // Before the delete dialog, which throws if the user cancels it: these renames and upgrades
    // were announced before Repair and don't depend on the deletion.
    const failedOnRepairedItems = await this.repairAttachmentsOfRepairedItems(
      userId,
      workingData.fieldsRemovedCipherIds,
      logger,
    );
    const failedDeletions = await this.deleteUnrecoverable(userId, logger);

    if (
      failedUpgrades > 0 ||
      failedRenames > 0 ||
      failedDeletions > 0 ||
      failedOnRepairedItems > 0
    ) {
      throw new Error(
        `Attachment recovery failed: ${failedUpgrades} upgrades, ${failedRenames} renames, ${failedDeletions} deletions and ${failedOnRepairedItems} repairs on repaired items failed`,
      );
    }
  }

  /**
   * Gives each attachment whose file name was lost a placeholder name, by saving the item with the
   * new name. The SDK encrypts the name and re-wraps the attachment's recovered key; the file
   * itself isn't touched. Like upgrading, this keeps the user's data, so it runs without asking.
   * Returns the number of failures.
   */
  private async renameNameLost(userId: UserId, logger: LogRecorder): Promise<number> {
    const renamable = this.renamable();
    if (renamable.length === 0) {
      return 0;
    }

    logger.record(`Renaming ${renamable.length} attachments with a lost file name`);
    let failed = 0;
    for (const pair of renamable) {
      try {
        await this.rename(pair, userId, logger);
      } catch (error) {
        failed++;
        logger.record(`${label(pair)} could not be renamed or upgraded: ${errorMessage(error)}`);
      }
    }
    return failed;
  }

  /** Renames one attachment, then upgrades it if it is legacy. Throws if either fails. */
  private async rename(pair: CipherAttachmentPair, userId: UserId, logger: LogRecorder) {
    const currentView = await this.currentView(pair, userId);
    const attachment = currentView.attachments?.find((a) => a.id === pair.attachment.id);

    if (attachment == null) {
      logger.record(`${label(pair)} was already removed`);
      return;
    }
    if (!attachment.hasDecryptionError) {
      logger.record(`${label(pair)} was already renamed`);
      return;
    }

    attachment.fileName = this.i18nService.t("recoveredAttachmentFileName", pair.attachment.id!);
    const renamed = await this.cipherService.updateWithServer(currentView, userId);
    logger.record(`${label(pair)} was renamed`);

    // A legacy attachment couldn't be upgraded while its name was broken: the upgrade decrypts
    // the name first. Now that it has one, upgrade it in the same repair.
    if (attachment.key == null && canDelete(pair.cipher)) {
      await this.cipherService.upgradeOldCipherAttachments(renamed, userId, pair.attachment.id);
      logger.record(`${label(pair)} was upgraded after being renamed`);
    }
  }

  /**
   * Checks the attachments of items the cipher step just repaired, which diagnostics couldn't
   * reach (see `uncheckedRepairedItems`), and does the repairs that keep data: renaming and
   * upgrading. An attachment that would need deleting, or couldn't be checked, is left for the
   * next diagnostics run, so the user sees and confirms it first. Returns the number of failures.
   */
  private async repairAttachmentsOfRepairedItems(
    userId: UserId,
    fieldsRemovedCipherIds: Set<string>,
    logger: LogRecorder,
  ): Promise<number> {
    let failed = 0;
    for (const cipherId of this.uncheckedRepairedItems(fieldsRemovedCipherIds)) {
      let cipher: Cipher;
      let view: CipherView;
      try {
        cipher = await this.cipherService.get(cipherId, userId);
        view = await this.cipherEncryptionService.decrypt(cipher, userId);
      } catch (error) {
        failed++;
        logger.record(
          `Attachments on repaired cipher ${cipherId} could not be checked: ${errorMessage(error)}`,
        );
        continue;
      }

      for (const attachment of view.attachments ?? []) {
        const pair: CipherAttachmentPair = { cipher, attachment };
        try {
          await this.repairWithoutAsking(pair, view, userId, logger);
        } catch (error) {
          failed++;
          logger.record(`${label(pair)} could not be repaired: ${errorMessage(error)}`);
        }
      }
    }
    return failed;
  }

  /**
   * Diagnoses one attachment of a just-repaired item and does the repairs that keep data. Anything
   * that would need deleting, or couldn't be checked, waits for the next run.
   */
  private async repairWithoutAsking(
    pair: CipherAttachmentPair,
    view: CipherView,
    userId: UserId,
    logger: LogRecorder,
  ): Promise<void> {
    const diagnosis = await this.diagnose(pair, userId, logger);
    if (diagnosis === Diagnosis.NameLost && canEdit(pair.cipher)) {
      await this.rename(pair, userId, logger);
    } else if (diagnosis === Diagnosis.NeedsUpgrade && canDelete(pair.cipher)) {
      await this.cipherService.upgradeOldCipherAttachments(view, userId, pair.attachment.id);
      logger.record(`${label(pair)} was upgraded`);
    } else if (diagnosis === Diagnosis.Unchecked || diagnosis === Diagnosis.Unrecoverable) {
      logger.record(`${label(pair)} is left for the next run`);
    }
  }

  /**
   * Upgrading is not destructive, so it runs without asking. A failed upgrade is never followed by
   * a deletion: the contents decrypted during diagnostics, so the file is healthy and the failure
   * is most likely a download or upload problem. Returns the number of failures.
   */
  private async upgrade(userId: UserId, logger: LogRecorder): Promise<number> {
    const upgradable = this.upgradable();
    if (upgradable.length === 0) {
      return 0;
    }

    logger.record(`Upgrading ${upgradable.length} attachments with old encryption`);
    let failed = 0;
    for (const pair of upgradable) {
      try {
        await this.cipherService.upgradeOldCipherAttachments(
          await this.currentView(pair, userId),
          userId,
          pair.attachment.id,
        );
        logger.record(`${label(pair)} was upgraded`);
      } catch (error) {
        failed++;
        logger.record(`${label(pair)} could not be upgraded: ${errorMessage(error)}`);
      }
    }
    return failed;
  }

  /** Asks before deleting unrecoverable attachments. Returns the number of failed deletions. */
  private async deleteUnrecoverable(userId: UserId, logger: LogRecorder): Promise<number> {
    const deletable = this.deletable();
    if (deletable.length === 0) {
      return 0;
    }

    const notDeletableCount = this.notDeletable().length;
    logger.record(
      `Showing confirmation dialog for ${deletable.length} attachments; ${notDeletableCount} unrecoverable attachments can't be deleted`,
    );

    const content =
      notDeletableCount > 0
        ? {
            key: "recoveryDeleteAttachmentsWithUndeletableDesc",
            placeholders: [deletable.length, notDeletableCount],
          }
        : { key: "recoveryDeleteAttachmentsCountDesc", placeholders: [deletable.length] };

    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "recoveryDeleteAttachmentsTitle" },
      content,
      acceptButtonText: { key: "ok" },
      cancelButtonText: { key: "cancel" },
      type: "danger",
    });

    if (!confirmed) {
      logger.record("User cancelled attachment deletion");
      throw new Error("Attachment recovery cancelled by user");
    }

    let failed = 0;
    for (const pair of deletable) {
      try {
        await this.cipherService.deleteAttachmentWithServer(
          pair.cipher.id,
          pair.attachment.id!,
          userId,
          false,
        );
        logger.record(`${label(pair)} was deleted`);
      } catch (error) {
        failed++;
        logger.record(`${label(pair)} could not be deleted: ${errorMessage(error)}`);
      }
    }
    return failed;
  }

  /**
   * Reads and decrypts the item again rather than trusting diagnostics: an earlier repair may
   * already have changed it, and a save has to send its current revision date.
   */
  private async currentView(pair: CipherAttachmentPair, userId: UserId): Promise<CipherView> {
    const current = await this.cipherService.get(pair.cipher.id, userId);
    return this.cipherEncryptionService.decrypt(current, userId);
  }
}
