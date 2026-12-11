// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { firstValueFrom } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType } from "@bitwarden/common/vault/enums";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, KeyGenerationService } from "@bitwarden/legacy-crypto";

import { UpgradeBitwardenPasswordProtectedImporter } from "../importers/bitwarden-upgrade/upgrade-bitwarden-password-protected-importer";
import { Importer } from "../importers/importer";
import { KeeperDirectImporter } from "../importers/keeper/keeper-direct-importer";
import { ImportOption, ImportType, importOptionsById } from "../models/import-options";
import { ImportResult } from "../models/import-result";
import { importUpgradeOptionsById, UpgradeImportType } from "../models/import-upgrade-options";
import {
  ImportResultError,
  ImportResultErrorKey,
  ImportUpgradeResult,
} from "../models/import-upgrade-result";

import { ImportApiServiceAbstraction } from "./import-api.service.abstraction";
import { ImportUpgradeServiceAbstraction } from "./import-upgrade.service.abstraction";
import { ImportService } from "./import.service";
import { restrictedTypesForDestination } from "./restricted-types-for-destination";

const isImportType = (id: string): id is ImportType =>
  Object.prototype.hasOwnProperty.call(importOptionsById, id);

// The cloud server's text for an import over its size limits. It carries no code, so it is matched.
const SERVER_IMPORT_LIMIT_MESSAGE = "You cannot import this much data at once.";

/** `ImportService` for the upgraded import flow: reads the upgrade options table, uses importers
 *  that report a failure key, and throws errors that carry it. The legacy flow keeps using
 *  `ImportService` unchanged.
 *
 *  TODO: remove once pm-35053-import-upgrade is retired */
export class ImportUpgradeService extends ImportService implements ImportUpgradeServiceAbstraction {
  private readonly importerDeps: {
    keyService: KeyService;
    encryptService: EncryptService;
    i18nService: I18nService;
    cipherService: CipherService;
    keyGenerationService: KeyGenerationService;
    accountService: AccountService;
    configService: ConfigService;
    logService: LogService;
  };

  constructor(
    cipherService: CipherService,
    folderService: FolderService,
    importApiService: ImportApiServiceAbstraction,
    i18nService: I18nService,
    collectionService: CollectionService,
    keyService: KeyService,
    encryptService: EncryptService,
    keyGenerationService: KeyGenerationService,
    accountService: AccountService,
    restrictedItemTypesService: RestrictedItemTypesService,
    configService: ConfigService,
    sdkService: SdkService,
    logService: LogService,
  ) {
    super(
      cipherService,
      folderService,
      importApiService,
      i18nService,
      collectionService,
      keyService,
      encryptService,
      keyGenerationService,
      accountService,
      restrictedItemTypesService,
      configService,
      sdkService,
      logService,
    );
    this.importerDeps = {
      keyService,
      encryptService,
      i18nService,
      cipherService,
      keyGenerationService,
      accountService,
      configService,
      logService,
    };
  }

  override getImportOption(id: UpgradeImportType): ImportOption | undefined {
    const option = importUpgradeOptionsById[id];
    return option ? { id, ...option } : undefined;
  }

  override getImporter(
    format: UpgradeImportType | "bitwardenpasswordprotected",
    promptForPassword_callback: () => Promise<string>,
    organizationId?: OrganizationId,
  ): Importer {
    if (format !== "bitwardenjson" && format !== "bitwardenpasswordprotected") {
      // A picker vendor id (e.g. "keepass") has no importer of its own.
      return isImportType(format)
        ? super.getImporter(format, promptForPassword_callback, organizationId)
        : null;
    }
    if (promptForPassword_callback == null) {
      return null;
    }

    const deps = this.importerDeps;
    const importer = new UpgradeBitwardenPasswordProtectedImporter(
      deps.keyService,
      deps.encryptService,
      deps.i18nService,
      deps.cipherService,
      deps.keyGenerationService,
      deps.accountService,
      promptForPassword_callback,
      deps.configService,
      deps.logService,
    );
    importer.organizationId = organizationId;
    return importer;
  }

  /** Parses and checks `fileContents` exactly as `import` does, without importing. Credential
   *  parsing stages the result for location selection, which imports it. */
  async parse(importer: Importer, fileContents: string): Promise<ImportResult> {
    const importResult = await this.parseContents(importer, fileContents);
    this.validateParsed(importResult);
    return importResult;
  }

  override async import(
    importer: Importer,
    fileContents: string,
    organizationId: OrganizationId = null,
    selectedImportTarget: FolderView | CollectionView = null,
    canAccessImportExport: boolean,
  ): Promise<ImportResult> {
    return this.importImportResult(
      await this.parseContents(importer, fileContents),
      organizationId,
      selectedImportTarget,
      canAccessImportExport,
    );
  }

  private async parseContents(importer: Importer, fileContents: string): Promise<ImportResult> {
    try {
      return await importer.parse(fileContents);
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new ImportResultError(
          this.importerDeps.i18nService.t("importFormatError"),
          ImportResultErrorKey.InvalidFormat,
        );
      }
      throw error;
    }
  }

  protected override async restrictedTypesFor(
    organizationId: OrganizationId | null,
  ): Promise<CipherType[]> {
    return restrictedTypesForDestination(
      await firstValueFrom(this.restrictedItemTypesService.restricted$),
      organizationId,
    );
  }

  toOrganizationShape(importResult: ImportResult, organizationId: OrganizationId): void {
    new KeeperDirectImporter(this.importerDeps.configService, this.logService).moveToOrganization(
      importResult,
      organizationId,
    );
  }

  /** The checks `importImportResult` runs before it imports, for a result parsed elsewhere. */
  validateParsed(importResult: ImportResult): void {
    this.throwIfFailed(importResult);
    this.validateImportResult(importResult);
  }

  private throwIfFailed(importResult: ImportResult): void {
    if (!importResult.success && !Utils.isNullOrWhitespace(importResult.errorMessage)) {
      throw new ImportResultError(
        importResult.errorMessage,
        (importResult instanceof ImportUpgradeResult ? importResult.errorKey : undefined) ??
          ImportResultErrorKey.InvalidStructure,
      );
    }
  }

  private hasNoItemsOrFolders(importResult: ImportResult): boolean {
    return (
      importResult.success && importResult.folders.length === 0 && importResult.ciphers.length === 0
    );
  }

  private nothingImportedError(): ImportResultError {
    return new ImportResultError(
      this.importerDeps.i18nService.t("importNothingError"),
      ImportResultErrorKey.NothingImported,
    );
  }

  protected override validateImportResult(importResult: ImportResult): void {
    if (this.hasNoItemsOrFolders(importResult)) {
      if (importResult.collections.length === 0) {
        throw this.nothingImportedError();
      }
      // Collections only: the destination decides whether they can be imported.
      return;
    }
    try {
      super.validateImportResult(importResult);
    } catch (error) {
      // What remains is a result with no message or data that looks like garbage.
      throw new ImportResultError(
        error instanceof Error ? error.message : String(error),
        ImportResultErrorKey.InvalidFormat,
      );
    }
  }

  override async importImportResult(
    importResult: ImportResult,
    organizationId: OrganizationId = null,
    selectedImportTarget: FolderView | CollectionView = null,
    canAccessImportExport: boolean = false,
  ): Promise<ImportResult> {
    this.throwIfFailed(importResult);
    // A personal vault import posts only items and folders, never collections.
    if (organizationId == null && this.hasNoItemsOrFolders(importResult)) {
      throw this.nothingImportedError();
    }
    try {
      return await super.importImportResult(
        importResult,
        organizationId,
        selectedImportTarget,
        canAccessImportExport,
      );
    } catch (error) {
      if (error instanceof Error && error.message === SERVER_IMPORT_LIMIT_MESSAGE) {
        throw new ImportResultError(
          this.importerDeps.i18nService.t("importTooMuchData"),
          ImportResultErrorKey.TooMuchData,
        );
      }
      throw error;
    }
  }
}
