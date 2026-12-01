import { UserKey } from "@bitwarden/common/types/key";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { Folder } from "@bitwarden/common/vault/models/domain/folder";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { UserId } from "@bitwarden/user-core";

import { LogRecorder } from "../log-recorder";

/**
 * A recovery step performs diagnostics and recovery actions on a specific domain, such as ciphers.
 */
export abstract class RecoveryStep {
  /** Title of the recovery step, as an i18n key. */
  abstract title: string;

  /** Localized detail about the outcome, shown under the step once diagnostics have run. */
  message?: string;

  /** Items this step repaired on this page, shown as links so the user can check them. */
  repairedItems?: RepairedItem[];

  /**
   * Runs diagnostics on the provided working data.
   * Returns true if no issues were found, false otherwise.
   */
  abstract runDiagnostics(workingData: RecoveryWorkingData, logger: LogRecorder): Promise<boolean>;

  /**
   * Returns whether recovery can be performed
   */
  abstract canRecover(workingData: RecoveryWorkingData): boolean;

  /**
   * Performs recovery on the provided working data.
   */
  abstract runRecovery(workingData: RecoveryWorkingData, logger: LogRecorder): Promise<void>;
}

/** A vault item a repair changed, with its name for display only. Never logged. */
export type RepairedItem = { id: string; name: string };

/**
 * Data used during the recovery process, passed between steps.
 */
export type RecoveryWorkingData = {
  userId: UserId | null;
  userKey: UserKey | null;
  isPrivateKeyCorrupt: boolean;
  ciphers: Cipher[];
  /**
   * Ciphers that fully decrypt, filled in by the cipher step. Follows the strict-decryption
   * setting: with it on, an item with any undecryptable field is left out. `null` when the cipher
   * step couldn't decrypt at all, so later steps can tell "nothing decrypted" from "didn't run".
   */
  decryptedCiphers: CipherView[] | null;
  /**
   * IDs of items with some fields that fail to decrypt, filled in by the cipher step's
   * diagnostics. With strict decryption off, these can still be in `decryptedCiphers`.
   */
  partlyCorruptedCipherIds: Set<string>;
  /**
   * IDs of items whose corrupted fields the cipher step removed during Repair, so the attachment
   * step can check attachments that diagnostics couldn't reach.
   */
  fieldsRemovedCipherIds: Set<string>;
  folders: Folder[];
};
