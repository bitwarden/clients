// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import {
  CipherWithIdExport,
  CollectionWithIdExport,
  FolderWithIdExport,
} from "@bitwarden/common/models/export";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  SshKeyImporter,
  SshKeyImportError,
} from "@bitwarden/common/vault/services/ssh-key-importer";
import {
  BitwardenJsonExport,
  BitwardenUnEncryptedIndividualJsonExport,
  BitwardenUnEncryptedJsonExport,
  BitwardenUnEncryptedOrgJsonExport,
  isOrgUnEncrypted,
  isUnencrypted,
} from "@bitwarden/vault-export-core";

import { ImportRecordError } from "../../models/import-record-error";
import { ImportResult } from "../../models/import-result";
import { BaseImporter } from "../base-importer";
import { Importer } from "../importer";

export class BitwardenJsonImporter extends BaseImporter implements Importer {
  protected readonly sshKeyImporter: SshKeyImporter;

  protected constructor(configService: ConfigService, logService: LogService) {
    super(logService);
    this.sshKeyImporter = new SshKeyImporter(configService);
  }

  async parse(data: string): Promise<ImportResult> {
    const results: BitwardenJsonExport = JSON.parse(data);
    if (results == null || results.items == null) {
      const result = new ImportResult();
      result.success = false;
      return result;
    }

    if (!isUnencrypted(results)) {
      throw new Error("Data is encrypted. Use BitwardenEncryptedJsonImporter instead.");
    }
    return await this.parseDecrypted(results);
  }

  private async parseDecrypted(results: BitwardenUnEncryptedJsonExport): Promise<ImportResult> {
    const importResult = new ImportResult();

    const groupingsMap = isOrgUnEncrypted(results)
      ? await this.parseCollections(results, importResult)
      : await this.parseFolders(results, importResult);
    await this.sshKeyImporter.loadFeatureFlags();

    for (const c of results.items) {
      const cipher = CipherWithIdExport.toView(c);
      // reset ids in case they were set for some reason
      cipher.id = null;
      cipher.organizationId = null;
      cipher.collectionIds = null;
      cipher.key = null;

      // make sure password history is limited
      if (cipher.passwordHistory != null && cipher.passwordHistory.length > 5) {
        cipher.passwordHistory = cipher.passwordHistory.slice(0, 5);
      }

      if (!this.reencodeSshKey(cipher, c.id, importResult)) {
        continue;
      }

      if (!this.organization && c.folderId != null && groupingsMap.has(c.folderId)) {
        importResult.folderRelationships.push([
          importResult.ciphers.length,
          groupingsMap.get(c.folderId),
        ]);
      } else if (this.organization && c.collectionIds != null) {
        c.collectionIds.forEach((cId) => {
          if (groupingsMap.has(cId)) {
            importResult.collectionRelationships.push([
              importResult.ciphers.length,
              groupingsMap.get(cId),
            ]);
          }
        });
      }

      this.cleanupCipher(cipher);
      importResult.ciphers.push(cipher);
    }

    importResult.success = true;
    return importResult;
  }

  /**
   * Replaces the SSH key of `cipher` with the SDK's re-encoding of it. Returns false, and reports
   * `id` in `importResult`, for a key the SDK cannot import. Requires
   * `sshKeyImporter.loadFeatureFlags`.
   */
  protected reencodeSshKey(cipher: CipherView, id: string, importResult: ImportResult): boolean {
    if (cipher.type !== CipherType.SshKey) {
      return true;
    }

    try {
      cipher.sshKey = this.sshKeyImporter.import(cipher.sshKey?.privateKey);
      return true;
    } catch (e) {
      if (!(e instanceof SshKeyImportError)) {
        throw e;
      }
      importResult.errors.push(new ImportRecordError(id, this.sshKeyErrorReason(e.failure)));
      return false;
    }
  }

  private async parseFolders(
    data: BitwardenUnEncryptedIndividualJsonExport,
    importResult: ImportResult,
  ): Promise<Map<string, number>> {
    const groupingsMap = new Map<string, number>();
    if (data.folders == null) {
      return groupingsMap;
    }

    for (const f of data.folders) {
      const folderView = FolderWithIdExport.toView(f);
      if (folderView != null) {
        groupingsMap.set(f.id, importResult.folders.length);
        importResult.folders.push(folderView);
      }
    }
    return groupingsMap;
  }

  private async parseCollections(
    data: BitwardenUnEncryptedOrgJsonExport,
    importResult: ImportResult,
  ): Promise<Map<string, number>> {
    const groupingsMap = new Map<string, number>();
    if (data.collections == null) {
      return groupingsMap;
    }

    for (const c of data.collections) {
      const collectionView = CollectionWithIdExport.toView(c);
      collectionView.organizationId = null;

      if (collectionView != null) {
        groupingsMap.set(c.id, importResult.collections.length);
        importResult.collections.push(collectionView);
      }
    }
    return groupingsMap;
  }
}
