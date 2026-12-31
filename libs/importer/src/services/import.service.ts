// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { firstValueFrom, map, switchMap } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { CollectionService, CollectionWithIdRequest } from "@bitwarden/admin-console/common";
import {
  CollectionView,
  CollectionTypes,
} from "@bitwarden/common/admin-console/models/collections";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { ImportCiphersRequest } from "@bitwarden/common/models/request/import-ciphers.request";
import { ImportOrganizationCiphersRequest } from "@bitwarden/common/models/request/import-organization-ciphers.request";
import { KvpRequest } from "@bitwarden/common/models/request/kvp.request";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { asUuid, SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType, toCipherTypeName } from "@bitwarden/common/vault/enums";
import { CipherRequest } from "@bitwarden/common/vault/models/request/cipher.request";
import { FolderWithOptionalIdRequest } from "@bitwarden/common/vault/models/request/folder-with-optional-id.request";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, KeyGenerationService } from "@bitwarden/legacy-crypto";
import { ImportOptions, ImporterClient, OnePasswordAccount } from "@bitwarden/sdk-internal";

import {
  ArcCsvImporter,
  AscendoCsvImporter,
  AvastCsvImporter,
  AvastJsonImporter,
  AviraCsvImporter,
  BitwardenCsvImporter,
  BitwardenPasswordProtectedImporter,
  BlackBerryCsvImporter,
  BlurCsvImporter,
  ButtercupCsvImporter,
  ChromeCsvImporter,
  ClipperzHtmlImporter,
  CodebookCsvImporter,
  DashlaneCsvImporter,
  DashlaneJsonImporter,
  EncryptrCsvImporter,
  EnpassCsvImporter,
  EnpassJsonImporter,
  FirefoxCsvImporter,
  FSecureFskImporter,
  GnomeJsonImporter,
  KasperskyTxtImporter,
  KeePass2XmlImporter,
  KeePassXCsvImporter,
  KeeperCsvImporter,
  KeeperJsonImporter,
  LastPassCsvImporter,
  LogMeOnceCsvImporter,
  MSecureCsvImporter,
  MeldiumCsvImporter,
  MykiCsvImporter,
  NetwrixPasswordSecureCsvImporter,
  NordPassCsvImporter,
  OnePassword1PifImporter,
  OnePassword1PuxImporter,
  OnePasswordMacCsvImporter,
  OnePasswordWinCsvImporter,
  PadlockCsvImporter,
  PassKeepCsvImporter,
  PasskyJsonImporter,
  PassmanJsonImporter,
  PasspackCsvImporter,
  PasswordAgentCsvImporter,
  PasswordBossJsonImporter,
  PasswordDragonXmlImporter,
  PasswordSafeXmlImporter,
  PasswordWalletTxtImporter,
  ProtonPassJsonImporter,
  PsonoJsonImporter,
  RememBearCsvImporter,
  RoboFormCsvImporter,
  SafariCsvImporter,
  SafeInCloudXmlImporter,
  SaferPassCsvImporter,
  SecureSafeCsvImporter,
  SplashIdCsvImporter,
  StickyPasswordXmlImporter,
  TrueKeyCsvImporter,
  UpmCsvImporter,
  YotiCsvImporter,
  ZohoVaultCsvImporter,
  PasswordXPCsvImporter,
  PasswordDepot17XmlImporter,
  DelineaXmlImporter,
  DelineaCsvImporter,
} from "../importers";
import { Importer } from "../importers/importer";
import {
  importOptions,
  importOptionsById,
  ImportOption,
  ImportType,
} from "../models/import-options";
import { CollectionRelationship, FolderRelationship, ImportResult } from "../models/import-result";
import {
  buildSdkImporterRegistry,
  OnePasswordImportRequest,
  OnePasswordImportSummary,
  OnePasswordSignInAddress,
  OnePasswordSignInMethods,
  OnePasswordSsoImportRequest,
  OpenedOnePasswordAccount,
  resolveSdkImportTargets,
  SdkImportCredentials,
  SdkImporterRegistry,
  SdkImportSummary,
} from "../sdk";
import { toSdkCipherType } from "../sdk/sdk-cipher-type";
import { toSdkCollectionType } from "../sdk/sdk-collection-type";
import { ImportApiServiceAbstraction } from "../services/import-api.service.abstraction";
import { ImportServiceAbstraction } from "../services/import.service.abstraction";

export class ImportService implements ImportServiceAbstraction {
  importOptions = importOptions;

  private readonly sdkImporters: SdkImporterRegistry = buildSdkImporterRegistry();

  constructor(
    private cipherService: CipherService,
    private folderService: FolderService,
    private importApiService: ImportApiServiceAbstraction,
    private i18nService: I18nService,
    private collectionService: CollectionService,
    private keyService: KeyService,
    private encryptService: EncryptService,
    private keyGenerationService: KeyGenerationService,
    private accountService: AccountService,
    protected restrictedItemTypesService: RestrictedItemTypesService,
    private configService: ConfigService,
    private sdkService: SdkService,
    protected logService: LogService,
  ) {}

  getImportOptions(): ImportOption[] {
    return [...this.importOptions];
  }

  getImportOption(id: ImportType): ImportOption | undefined {
    const option = importOptionsById[id];
    return option ? { id, ...option } : undefined;
  }

  async import(
    importer: Importer,
    fileContents: string,
    organizationId: OrganizationId = null,
    selectedImportTarget: FolderView | CollectionView = null,
    canAccessImportExport: boolean,
  ): Promise<ImportResult> {
    let importResult: ImportResult;
    try {
      importResult = await importer.parse(fileContents);
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error(this.i18nService.t("importFormatError"));
      }
      throw error;
    }

    return this.importImportResult(
      importResult,
      organizationId,
      selectedImportTarget,
      canAccessImportExport,
    );
  }

  async importImportResult(
    importResult: ImportResult,
    organizationId: OrganizationId = null,
    selectedImportTarget: FolderView | CollectionView = null,
    canAccessImportExport: boolean = false,
  ): Promise<ImportResult> {
    this.validateImportResult(importResult);

    const restrictedItemTypes = await this.restrictedTypesFor(organizationId);

    if (restrictedItemTypes.length > 0) {
      const indexMap = new Map<number, number>();
      importResult.ciphers = importResult.ciphers.filter((cipher, index) => {
        if (restrictedItemTypes.includes(cipher.type)) {
          return false;
        }
        indexMap.set(index, indexMap.size);
        return true;
      });
      const remap = (relationships: [number, number][]): [number, number][] =>
        relationships
          .filter(([cipherIndex]) => indexMap.has(cipherIndex))
          .map(([cipherIndex, targetIndex]) => [indexMap.get(cipherIndex), targetIndex]);
      if (Array.isArray(importResult.folderRelationships)) {
        importResult.folderRelationships = remap(importResult.folderRelationships);
      }
      if (Array.isArray(importResult.collectionRelationships)) {
        importResult.collectionRelationships = remap(importResult.collectionRelationships);
      }
    }

    if (organizationId && !selectedImportTarget && !canAccessImportExport) {
      const hasUnassignedCollections =
        importResult.collectionRelationships.length < importResult.ciphers.length;
      if (hasUnassignedCollections) {
        throw new Error(this.i18nService.t("importUnassignedItemsError"));
      }
    }

    try {
      await this.setImportTarget(importResult, organizationId, selectedImportTarget);
      const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
      if (organizationId != null) {
        await this.handleOrganizationalImport(importResult, organizationId, userId);
      } else {
        await this.handleIndividualImport(importResult, userId);
      }
    } catch (error) {
      const errorResponse = new ErrorResponse(error, 400);
      throw this.handleServerError(errorResponse, importResult);
    }
    return importResult;
  }

  /**
   * The cipher types removed from an import. Legacy rule: every restricted type, whatever the
   * destination; ImportUpgradeService narrows it to what the destination org allows.
   */
  protected async restrictedTypesFor(
    _organizationId: OrganizationId | null,
  ): Promise<CipherType[]> {
    return firstValueFrom(
      this.restrictedItemTypesService.restricted$.pipe(
        map((restricted) => restricted.map((r) => r.cipherType)),
      ),
    );
  }

  /** Throws if a parsed result failed, is empty, or looks like unparseable data. Never imports. */
  protected validateImportResult(importResult: ImportResult): void {
    if (!importResult.success) {
      if (!Utils.isNullOrWhitespace(importResult.errorMessage)) {
        throw new Error(importResult.errorMessage);
      }
      throw new Error(this.i18nService.t("importFormatError"));
    }

    if (importResult.folders.length === 0 && importResult.ciphers.length === 0) {
      throw new Error(this.i18nService.t("importNothingError"));
    }

    if (importResult.ciphers.length > 0) {
      const halfway = Math.floor(importResult.ciphers.length / 2);
      const last = importResult.ciphers.length - 1;

      if (
        this.badData(importResult.ciphers[0]) &&
        this.badData(importResult.ciphers[halfway]) &&
        this.badData(importResult.ciphers[last])
      ) {
        throw new Error(this.i18nService.t("importFormatError"));
      }
    }
  }

  getImporter(
    format: ImportType | "bitwardenpasswordprotected",
    promptForPassword_callback: () => Promise<string>,
    organizationId: OrganizationId = null,
  ): Importer {
    if (promptForPassword_callback == null) {
      return null;
    }

    const importer = this.getImporterInstance(format, promptForPassword_callback);
    if (importer == null) {
      return null;
    }
    importer.organizationId = organizationId;
    return importer;
  }

  /** Maps an SDK importer error to a localization key, or `undefined` to surface the raw error. */
  sdkErrorMessageKey(format: ImportType, error: unknown): string | undefined {
    return this.sdkImporters.get(format)?.errorMessageKey?.(error);
  }

  /**
   * Runs an SDK-backed import: the SDK parses, encrypts, and submits the data, returning per-type
   * counts. The unlocked-client lifecycle and the org/permission guard live here; the per-format
   * SDK mapping lives in the registered strategy.
   */
  async importWithSdk(
    format: ImportType,
    file: Uint8Array,
    credentials: SdkImportCredentials,
    organizationId: OrganizationId = null,
    selectedImportTarget: FolderView | CollectionView = null,
    canAccessImportExport: boolean = false,
  ): Promise<SdkImportSummary> {
    const importer = this.sdkImporters.get(format);
    if (importer == null) {
      throw new Error(`No SDK importer registered for format '${format}'.`);
    }

    // Mirror the pipeline's guard: an org import with no target collection leaves every item
    // unassigned, which is only allowed with import/export permission.
    if (organizationId && !selectedImportTarget && !canAccessImportExport) {
      throw new Error(this.i18nService.t("importUnassignedItemsError"));
    }

    const restrictedTypes = await this.restrictedTypesFor(organizationId);
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));

    return await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          if (!sdk) {
            throw new Error("SDK not available");
          }
          using ref = sdk.take();
          return await importer.import(ref.value, file, credentials, {
            organizationId: organizationId ?? undefined,
            selectedImportTarget: selectedImportTarget ?? undefined,
            restrictedTypes,
          });
        }),
      ),
    );
  }

  /**
   * Signs in to 1Password through the SDK and imports the account. Unlike {@link importWithSdk}
   * there is no file: the SDK downloads and decrypts the vaults itself, asking `twoFactorUi` for a
   * code when the account requires one.
   */
  async importOnePassword(
    request: OnePasswordImportRequest,
    organizationId: OrganizationId = null,
    selectedImportTarget: FolderView | CollectionView = null,
    canAccessImportExport: boolean = false,
  ): Promise<OnePasswordImportSummary> {
    return await this.runOnePasswordImport(
      organizationId,
      selectedImportTarget,
      canAccessImportExport,
      (importers, options) =>
        importers.import_onepassword(request.credentials, request.twoFactorUi, options),
    );
  }

  /**
   * Like {@link importOnePassword}, for an account that signs in through its identity provider. The
   * SDK has `request.ui` take the user through that login and through the approval of the device,
   * which is a new one on every import.
   */
  async importOnePasswordSso(
    request: OnePasswordSsoImportRequest,
    organizationId: OrganizationId = null,
    selectedImportTarget: FolderView | CollectionView = null,
    canAccessImportExport: boolean = false,
  ): Promise<OnePasswordImportSummary> {
    return await this.runOnePasswordImport(
      organizationId,
      selectedImportTarget,
      canAccessImportExport,
      (importers, options) =>
        importers.import_onepassword_sso(request.credentials, request.ui, options),
    );
  }

  private async runOnePasswordImport(
    organizationId: OrganizationId | null,
    selectedImportTarget: FolderView | CollectionView | null,
    canAccessImportExport: boolean,
    run: (importers: ImporterClient, options: ImportOptions) => Promise<OnePasswordImportSummary>,
  ): Promise<OnePasswordImportSummary> {
    // Mirror the pipeline's guard: an org import with no target collection leaves every item
    // unassigned, which is only allowed with import/export permission.
    if (organizationId && !selectedImportTarget && !canAccessImportExport) {
      throw new Error(this.i18nService.t("importUnassignedItemsError"));
    }

    const restrictedTypes = await this.restrictedTypesFor(organizationId);
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));

    return await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          if (!sdk) {
            throw new Error("SDK not available");
          }
          using ref = sdk.take();
          return await run(
            ref.value.importers(),
            this.onePasswordImportOptions(organizationId, selectedImportTarget, restrictedTypes),
          );
        }),
      ),
    );
  }

  private onePasswordImportOptions(
    organizationId: OrganizationId | null,
    selectedImportTarget: FolderView | CollectionView | null,
    restrictedTypes: CipherType[],
  ): ImportOptions {
    const { folder, collection } = resolveSdkImportTargets({
      organizationId: organizationId ?? undefined,
      selectedImportTarget: selectedImportTarget ?? undefined,
      restrictedTypes,
    });
    return {
      organization_id: organizationId ? asUuid(organizationId) : undefined,
      target_folder: folder ? { id: asUuid(folder.id), name: folder.name } : undefined,
      target_collection: collection
        ? {
            id: asUuid(collection.id),
            name: collection.name,
            type: toSdkCollectionType(collection.type),
          }
        : undefined,
      restricted_types: restrictedTypes.map(toSdkCipherType),
    };
  }

  /**
   * Signs in to 1Password through the SDK and downloads the account, asking `twoFactorUi` for a
   * code when it requires one. Nothing is submitted: where the items go is chosen afterwards, and
   * the account is passed to {@link submitOnePassword}.
   */
  async openOnePassword(request: OnePasswordImportRequest): Promise<OpenedOnePasswordAccount> {
    return await this.openOnePasswordAccount((importers) =>
      importers.open_onepassword_account(request.credentials, request.twoFactorUi),
    );
  }

  /** Like {@link openOnePassword}, for an account that signs in through its identity provider. */
  async openOnePasswordSso(
    request: OnePasswordSsoImportRequest,
  ): Promise<OpenedOnePasswordAccount> {
    return await this.openOnePasswordAccount((importers) =>
      importers.open_onepassword_account_sso(request.credentials, request.ui),
    );
  }

  private async openOnePasswordAccount(
    open: (importers: ImporterClient) => Promise<OnePasswordAccount>,
  ): Promise<OpenedOnePasswordAccount> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const handle = await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          if (!sdk) {
            throw new Error("SDK not available");
          }
          using ref = sdk.take();
          return await open(ref.value.importers());
        }),
      ),
    );
    return new OpenedOnePasswordAccount(handle, userId);
  }

  /**
   * Submits an account from {@link openOnePassword} to the personal vault or the organization. The
   * SDK consumes the account once it is reached, whether or not the submit succeeds, so the caller
   * checks `opened.consumed` after a failure: an account that was not reached can be submitted
   * again.
   */
  async submitOnePassword(
    opened: OpenedOnePasswordAccount,
    organizationId: OrganizationId = null,
    selectedImportTarget: FolderView | CollectionView = null,
    canAccessImportExport: boolean = false,
  ): Promise<SdkImportSummary> {
    // Mirror the pipeline's guard: an org import with no target collection leaves every item
    // unassigned, which is only allowed with import/export permission.
    if (organizationId && !selectedImportTarget && !canAccessImportExport) {
      throw new Error(this.i18nService.t("importUnassignedItemsError"));
    }

    const restrictedTypes = await this.restrictedTypesFor(organizationId);
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    // The account holds one user's vault, which another must not receive.
    if (userId !== opened.userId) {
      opened.release();
      throw new Error("The 1Password account was opened for another user.");
    }

    return await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          if (!sdk) {
            throw new Error("SDK not available");
          }
          using ref = sdk.take();
          const importers = ref.value.importers();
          const options = this.onePasswordImportOptions(
            organizationId,
            selectedImportTarget,
            restrictedTypes,
          );
          return await importers.submit_onepassword_account(opened.take(), options);
        }),
      ),
    );
  }

  async onePasswordSignInMethods(
    username: string,
    signInAddress: OnePasswordSignInAddress,
  ): Promise<OnePasswordSignInMethods> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    return await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          if (!sdk) {
            throw new Error("SDK not available");
          }
          using ref = sdk.take();
          return await ref.value.importers().onepassword_sign_in_methods(username, signInAddress);
        }),
      ),
    );
  }

  // Intentionally redundant with respect to importOptions/SdkImporterRegistry because of heterogeneous
  // constructor dependencies (e.g. BitwardenPasswordProtectedImporter needs 6 injected services)
  private getImporterInstance(
    format: ImportType | "bitwardenpasswordprotected",
    promptForPassword_callback: () => Promise<string>,
  ) {
    if (format == null) {
      return null;
    }

    switch (format) {
      case "bitwardencsv":
        return new BitwardenCsvImporter(this.logService);
      case "bitwardenjson":
      case "bitwardenpasswordprotected":
        return new BitwardenPasswordProtectedImporter(
          this.keyService,
          this.encryptService,
          this.i18nService,
          this.cipherService,
          this.keyGenerationService,
          this.accountService,
          promptForPassword_callback,
          this.configService,
          this.logService,
        );
      case "lastpasscsv":
      case "passboltcsv":
        return new LastPassCsvImporter(this.configService, this.logService);
      case "keepassxcsv":
        return new KeePassXCsvImporter(this.logService);
      case "aviracsv":
        return new AviraCsvImporter(this.logService);
      case "blurcsv":
        return new BlurCsvImporter(this.logService);
      case "safeincloudxml":
        return new SafeInCloudXmlImporter(this.logService);
      case "padlockcsv":
        return new PadlockCsvImporter(this.logService);
      case "keepass2xml":
        return new KeePass2XmlImporter(this.logService);
      case "arccsv":
        return new ArcCsvImporter(this.logService);
      case "edgecsv":
      case "chromecsv":
      case "operacsv":
      case "vivaldicsv":
      case "bravecsv":
        return new ChromeCsvImporter(this.logService);
      case "firefoxcsv":
        return new FirefoxCsvImporter(this.logService);
      case "upmcsv":
        return new UpmCsvImporter(this.logService);
      case "saferpasscsv":
        return new SaferPassCsvImporter(this.logService);
      case "safaricsv":
        return new SafariCsvImporter(this.logService);
      case "meldiumcsv":
        return new MeldiumCsvImporter(this.logService);
      case "1password1pif":
        return new OnePassword1PifImporter(this.configService, this.logService);
      case "1password1pux":
        return new OnePassword1PuxImporter(this.configService, this.logService);
      case "1passwordwincsv":
        return new OnePasswordWinCsvImporter(this.logService);
      case "1passwordmaccsv":
        return new OnePasswordMacCsvImporter(this.logService);
      case "keepercsv":
        return new KeeperCsvImporter(this.configService, this.logService);
      case "keeperjson":
        return new KeeperJsonImporter(this.configService, this.logService);
      case "passworddragonxml":
        return new PasswordDragonXmlImporter(this.logService);
      case "enpasscsv":
        return new EnpassCsvImporter(this.logService);
      case "enpassjson":
        return new EnpassJsonImporter(this.logService);
      case "pwsafexml":
        return new PasswordSafeXmlImporter(this.logService);
      case "dashlanecsv":
        return new DashlaneCsvImporter(this.configService, this.logService);
      case "dashlanejson":
        return new DashlaneJsonImporter(this.logService);
      case "msecurecsv":
        return new MSecureCsvImporter(this.logService);
      case "stickypasswordxml":
        return new StickyPasswordXmlImporter(this.logService);
      case "truekeycsv":
        return new TrueKeyCsvImporter(this.logService);
      case "clipperzhtml":
        return new ClipperzHtmlImporter(this.logService);
      case "roboformcsv":
        return new RoboFormCsvImporter(this.logService);
      case "ascendocsv":
        return new AscendoCsvImporter(this.logService);
      case "passwordbossjson":
        return new PasswordBossJsonImporter(this.logService);
      case "zohovaultcsv":
        return new ZohoVaultCsvImporter(this.logService);
      case "splashidcsv":
        return new SplashIdCsvImporter(this.logService);
      case "passkeepcsv":
        return new PassKeepCsvImporter(this.logService);
      case "gnomejson":
        return new GnomeJsonImporter(this.logService);
      case "passwordagentcsv":
        return new PasswordAgentCsvImporter(this.logService);
      case "passpackcsv":
        return new PasspackCsvImporter(this.logService);
      case "passmanjson":
        return new PassmanJsonImporter(this.logService);
      case "avastcsv":
        return new AvastCsvImporter(this.logService);
      case "avastjson":
        return new AvastJsonImporter(this.logService);
      case "fsecurefsk":
        return new FSecureFskImporter(this.logService);
      case "kasperskytxt":
        return new KasperskyTxtImporter(this.logService);
      case "remembearcsv":
        return new RememBearCsvImporter(this.logService);
      case "passwordwallettxt":
        return new PasswordWalletTxtImporter(this.logService);
      case "mykicsv":
        return new MykiCsvImporter(this.logService);
      case "securesafecsv":
        return new SecureSafeCsvImporter(this.logService);
      case "logmeoncecsv":
        return new LogMeOnceCsvImporter(this.logService);
      case "blackberrycsv":
        return new BlackBerryCsvImporter(this.logService);
      case "buttercupcsv":
        return new ButtercupCsvImporter(this.logService);
      case "codebookcsv":
        return new CodebookCsvImporter(this.logService);
      case "encryptrcsv":
        return new EncryptrCsvImporter(this.logService);
      case "yoticsv":
        return new YotiCsvImporter(this.logService);
      case "nordpasscsv":
        return new NordPassCsvImporter(this.logService);
      case "psonojson":
        return new PsonoJsonImporter(this.logService);
      case "passkyjson":
        return new PasskyJsonImporter(this.logService);
      case "protonpass":
        return new ProtonPassJsonImporter(this.i18nService, this.configService, this.logService);
      case "passwordxpcsv":
        return new PasswordXPCsvImporter(this.logService);
      case "netwrixpasswordsecure":
        return new NetwrixPasswordSecureCsvImporter(this.logService);
      case "passworddepot17xml":
        return new PasswordDepot17XmlImporter(this.configService, this.logService);
      case "delineaxml":
        return new DelineaXmlImporter(this.logService);
      case "delineacsv":
        return new DelineaCsvImporter(this.logService);
      default:
        return null;
    }
  }

  private async handleIndividualImport(importResult: ImportResult, userId: UserId) {
    const request = new ImportCiphersRequest();

    const encryptedCiphers = await this.cipherService.encryptMany(importResult.ciphers, userId);

    for (const encryptedCipher of encryptedCiphers) {
      request.ciphers.push(new CipherRequest(encryptedCipher));
    }

    const userKey = await firstValueFrom(this.keyService.userKey$(userId));

    await this.addFolders(request, importResult, userKey);

    return await this.importApiService.postImportCiphers(request);
  }

  private async handleOrganizationalImport(
    importResult: ImportResult,
    organizationId: OrganizationId,
    userId: UserId,
  ) {
    const request = new ImportOrganizationCiphersRequest();

    // Set organization ID on all ciphers before batch encryption
    importResult.ciphers.forEach((cipher) => {
      cipher.organizationId = organizationId;
    });

    const encryptedCiphers = await this.cipherService.encryptMany(importResult.ciphers, userId);

    for (const encryptedCipher of encryptedCiphers) {
      request.ciphers.push(new CipherRequest(encryptedCipher));
    }

    const userKey = await firstValueFrom(this.keyService.userKey$(userId));

    await this.addFolders(request, importResult, userKey);

    if (importResult.collections != null) {
      for (let i = 0; i < importResult.collections.length; i++) {
        importResult.collections[i].organizationId = organizationId;
        const c = await this.collectionService.encrypt(importResult.collections[i], userId);
        request.collections.push(new CollectionWithIdRequest(c));
      }
    }
    if (importResult.collectionRelationships != null) {
      importResult.collectionRelationships.forEach((r) =>
        request.collectionRelationships.push(new KvpRequest(r[0], r[1])),
      );
    }
    return await this.importApiService.postImportOrganizationCiphers(organizationId, request);
  }

  private async addFolders(
    request: ImportCiphersRequest | ImportOrganizationCiphersRequest,
    importResult: ImportResult,
    userKey: UserKey,
  ) {
    if (importResult.folders != null) {
      for (let i = 0; i < importResult.folders.length; i++) {
        const f = await this.folderService.encrypt(importResult.folders[i], userKey);
        request.folders.push(new FolderWithOptionalIdRequest(f));
      }
    }
    if (importResult.folderRelationships != null) {
      importResult.folderRelationships.forEach((r) =>
        request.folderRelationships.push(new KvpRequest(r[0], r[1])),
      );
    }
  }

  private badData(c: CipherView) {
    return (
      (c.name == null || c.name === "--") &&
      c.type === CipherType.Login &&
      c.login != null &&
      Utils.isNullOrWhitespace(c.login.password)
    );
  }

  private handleServerError(errorResponse: ErrorResponse, importResult: ImportResult): Error {
    if (errorResponse.validationErrors == null) {
      return new Error(errorResponse.message);
    }

    let errorMessage = "";

    Object.entries(errorResponse.validationErrors).forEach(([key, value], index) => {
      let item;
      let itemType;
      const i = Number(key.match(/[0-9]+/)[0]);

      switch (key.match(/^\w+/)[0]) {
        case "Ciphers":
          item = importResult.ciphers[i];
          itemType = toCipherTypeName(item.type);
          break;
        case "Folders":
          item = importResult.folders[i];
          itemType = "Folder";
          break;
        case "Collections":
          item = importResult.collections[i];
          itemType = "Collection";
          break;
        default:
          return;
      }

      if (index > 0) {
        errorMessage += "\n\n";
      }

      if (itemType !== "Folder" && itemType !== "Collection") {
        errorMessage += "[" + (i + 1) + "] ";
      }

      errorMessage += "[" + itemType + '] "' + item.name + '": ' + value;
    });

    return new Error(errorMessage);
  }

  private async setImportTarget(
    importResult: ImportResult,
    organizationId: OrganizationId | undefined,
    importTarget: FolderView | CollectionView,
  ) {
    if (!importTarget) {
      return;
    }

    // Importing into an organization
    if (organizationId) {
      if (!(importTarget instanceof CollectionView)) {
        throw new Error(this.i18nService.t("errorAssigningTargetCollection"));
      }

      const noCollectionRelationShips: CollectionRelationship[] = [];
      importResult.ciphers.forEach((c, index) => {
        if (
          !Array.isArray(importResult.collectionRelationships) ||
          !importResult.collectionRelationships.some(([cipherPos]) => cipherPos === index)
        ) {
          noCollectionRelationShips.push([index, 0]);
        }
      });

      if (importTarget.type === CollectionTypes.DefaultUserCollection) {
        // For individual vault export files we preserve any existing folders
        if (importResult.folders.length > 0) {
          for (let i = 0; i < importResult.ciphers.length; i++) {
            const cipherFolderIndex = importResult.folders.findIndex(
              (f) => f.id === importResult.ciphers[i].folderId,
            );
            if (cipherFolderIndex !== -1) {
              importResult.folderRelationships.push([i, cipherFolderIndex]);
            }
          }
          // For organization vault export files we turn any collections into folders.
          // Ciphers can only have one folder (for now) so bail if any have multiple collections
        } else {
          if (
            importResult.ciphers.some(
              (_c, c_idx) =>
                importResult.collectionRelationships.filter((cr) => cr[0] === c_idx).length > 1,
            )
          ) {
            throw new Error(this.i18nService.t("errorImportingMyItemsMultiCollectionV2"));
          }
          importResult.folders = importResult.collections.map((c) => {
            const f = new FolderView();
            f.name = c.name;
            return f;
          });
          importResult.folderRelationships = importResult.collectionRelationships.map((c) => [
            c[0],
            c[1],
          ]);
        }
        // In either case set target collection to My Items...
        importResult.collections = [importTarget];
        importResult.targetCollectionIncluded = true;
        // ...and set the collection relationships accordingly
        importResult.collectionRelationships = importResult.ciphers.map((_c, idx) => [idx, 0]);
        return;
      }

      const collections = [...importResult.collections];
      importResult.collections = [importTarget];
      importResult.targetCollectionIncluded = true;
      collections.map((x) => {
        const f = new CollectionView(x);
        f.name = `${importTarget.name}/${x.name}`;
        importResult.collections.push(f);
      });

      const relationships = [...importResult.collectionRelationships];
      importResult.collectionRelationships = [...noCollectionRelationShips];
      relationships.map((x) => {
        importResult.collectionRelationships.push([x[0], x[1] + 1]);
      });

      return;
    }

    // Importing into personal vault
    if (!(importTarget instanceof FolderView)) {
      throw new Error(this.i18nService.t("errorAssigningTargetFolder"));
    }

    // Decide which ciphers have no folder from the folder relationships, not `cipher.folderId`.
    // Bitwarden JSON exports carry the source vault's folder ids on each item, so `folderId` can be
    // set on a cipher that has no folder in this import.
    const noFolderRelationShips: FolderRelationship[] = [];
    importResult.ciphers.forEach((c, index) => {
      if (!importResult.folderRelationships.some(([cipherPos]) => cipherPos === index)) {
        c.folderId = importTarget.id;
        noFolderRelationShips.push([index, 0]);
      }
    });

    const folders = [...importResult.folders];
    importResult.folders = [importTarget];
    importResult.targetFolderIncluded = true;
    folders.map((x) => {
      const newFolderName = `${importTarget.name}/${x.name}`;
      const f = new FolderView();
      f.name = newFolderName;
      importResult.folders.push(f);
    });

    const relationships = [...importResult.folderRelationships];
    importResult.folderRelationships = [...noFolderRelationShips];
    relationships.map((x) => {
      importResult.folderRelationships.push([x[0], x[1] + 1]);
    });
  }
}
