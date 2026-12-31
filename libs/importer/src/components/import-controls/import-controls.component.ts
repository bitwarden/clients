import { LiveAnnouncer } from "@angular/cdk/a11y";
import { DOCUMENT } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
} from "@angular/core";
import { takeUntilDestroyed, toObservable, toSignal } from "@angular/core/rxjs-interop";
import {
  AbstractControl,
  FormBuilder,
  FormControl,
  ReactiveFormsModule,
  TouchedChangeEvent,
  ValidatorFn,
  Validators,
} from "@angular/forms";
import { catchError, defer, filter, firstValueFrom, map, of, startWith, switchMap } from "rxjs";

import { AbstractThemingService } from "@bitwarden/angular/platform/services/theming/theming.service.abstraction";
import { BitSvg } from "@bitwarden/assets/svg";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ClientType } from "@bitwarden/common/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import {
  AsyncActionsModule,
  ButtonModule,
  CardContentComponent,
  DialogService,
  SegmentedCardComponent,
  SpinnerComponent,
  ToastService,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { isPasswordProtected } from "@bitwarden/vault-export-core";

import { KeeperRegion } from "../../importers/keeper/access";
import { Loader } from "../../metadata";
import {
  CredentialKind,
  ImportDestinationsState,
  ImportedFile,
  ImportOption,
  ImportResult,
  ImportResultError,
  ImportResultErrorKey,
  ImportType,
  SdkImportCredentials,
  UpgradeImportType,
} from "../../models";
import { isEmptySdkSummary, OnePasswordSignInDomain } from "../../sdk";
import {
  countCipherTypes,
  FileStepReturn,
  ImportDestinationServiceAbstraction,
  ImporterProfile,
  ImportStagingServiceAbstraction,
  OnePasswordStepReturn,
  ImportUpgradeMetadataServiceAbstraction,
  ImportUpgradeServiceAbstraction,
  readImportFileContents,
  StagedImport,
} from "../../services";
import { chromiumLoginsToCsv } from "../chrome/chromium-login-csv";
import { FilePasswordPromptComponent, ImportErrorDialogComponent } from "../dialog";
import { errorName } from "../error-name";
import { ImportOutcomePresenter } from "../import-confirmation/import-outcome-presenter";
import { pickerIconFor } from "../import-source-select/import-source-picker-metadata";
import {
  pickerAlwaysPromptsFormat,
  pickerDisplayNameFor,
  pickerFormatsFor,
} from "../import-source-select/picker-vendor-data";
import {
  requiredWithMessage,
  subdomainWithMessage,
  trimmedEmailWithMessage,
} from "../onepassword/onepassword-validators";

import {
  keeperEmailFormatValidator,
  keeperEmailRequiredValidator,
} from "./direct/keeper/keeper-email-validators";
import { KeeperInlineAuthUi } from "./direct/keeper/keeper-inline-auth-ui";
import { KeeperDirectImportRunner } from "./direct/keeper-direct-import-runner";
import {
  lastPassEmailFormatValidator,
  lastPassEmailRequiredValidator,
} from "./direct/lastpass/lastpass-email-validators";
import { LastPassInlineAuthUi } from "./direct/lastpass/lastpass-inline-auth-ui";
import { LastPassDirectImportRunner } from "./direct/lastpass-direct-import-runner";
import { OnePasswordInlineAuthUi } from "./direct/onepassword/onepassword-inline-auth-ui";
import { OnePasswordDirectImportRunner } from "./direct/onepassword-direct-import-runner";
import { OnePasswordSubmitter } from "./direct/onepassword-submitter";
import { ImportControlsChromiumComponent } from "./import-controls-chromium.component";
import { DirectStep, ImportControlsDirectComponent } from "./import-controls-direct.component";
import { ImportControlsManualComponent } from "./import-controls-manual.component";
import { ImportOutcome } from "./import-outcome";
import { KdbxFailure, kdbxFailureFor, kdbxSignatureFailure, kdbxSizeFailure } from "./kdbx-failure";
import {
  detectPasteContentShape,
  expectedPasteShapeFor,
  vendorSupportsPasteShapeNarrowing,
} from "./paste-content-shape";
import { presentImportOutcome } from "./present-import-outcome";

/** How import data is provided: vendor direct importer, Chromium importer, or file/paste. */
type ImportStrategy = "direct" | "chromium" | "manual";

const dedupe = (values: readonly string[]): readonly string[] => Array.from(new Set(values));

const toHint = (picked: readonly string[] | undefined, union: readonly string[]): string =>
  (picked?.length ? picked : union).map((type) => `.${type}`).join(", ");

function setEnabled(control: FormControl<unknown>, enabled: boolean): void {
  if (enabled && control.disabled) {
    control.enable();
  } else if (!enabled && control.enabled) {
    control.disable();
  }
}

// Bitwarden's encrypted JSON export, which only the Bitwarden source can read.
function isBitwardenEncryptedJson(contents: string): boolean {
  if (!contents.includes("encKeyValidation_DO_NOT_EDIT")) {
    return false;
  }
  try {
    return JSON.parse(contents)?.encrypted === true;
  } catch {
    return false;
  }
}

@Component({
  selector: "importer-controls",
  templateUrl: "./import-controls.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    ButtonModule,
    CardContentComponent,
    I18nPipe,
    ImportControlsChromiumComponent,
    ImportControlsDirectComponent,
    ImportControlsManualComponent,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SpinnerComponent,
  ],
  // Scoped to the component: the runners inject ImportUpgradeServiceAbstraction, which the host
  // components provide, and the login UIs hold per-import state.
  providers: [
    KeeperDirectImportRunner,
    LastPassDirectImportRunner,
    OnePasswordDirectImportRunner,
    OnePasswordSubmitter,
    KeeperInlineAuthUi,
    LastPassInlineAuthUi,
    OnePasswordInlineAuthUi,
  ],
})
export class ImportControlsComponent {
  private readonly formBuilder = inject(FormBuilder);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly liveAnnouncer = inject(LiveAnnouncer);
  private readonly dialogService = inject(DialogService);
  private readonly toastService = inject(ToastService);
  private readonly policyService = inject(PolicyService);
  private readonly accountService = inject(AccountService);
  private readonly syncService = inject(SyncService);
  private readonly presenter = inject(ImportOutcomePresenter);
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly importService = inject(ImportUpgradeServiceAbstraction);
  private readonly importMetadataService = inject(ImportUpgradeMetadataServiceAbstraction);
  private readonly destinationService = inject(ImportDestinationServiceAbstraction);
  private readonly stagingService = inject(ImportStagingServiceAbstraction);
  private readonly themingService = inject(AbstractThemingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly keeperUi = inject(KeeperInlineAuthUi);
  private readonly lastPassUi = inject(LastPassInlineAuthUi);
  private readonly onePasswordUi = inject(OnePasswordInlineAuthUi);

  /** The vendor chosen in step 1. */
  readonly importType = input.required<UpgradeImportType>();

  /** Fires when the import succeeds or its items are staged for location selection, not on button
   *  click. The host tells them apart by whether anything is staged. */
  readonly continue = output<void>();

  /** Fires when the user clicks Back. */
  readonly back = output<void>();

  private readonly clientType = this.platformUtilsService.getClientType();

  /** The vendor's `ImportOption`; format-specific instructions come from `activeInstructions`. */
  protected readonly vendor = computed<ImportOption>(() =>
    this.importService.getImportOption(this.importType())!,
  );

  /** The vendor name to interpolate. */
  protected readonly vendorName = computed(() => pickerDisplayNameFor(this.importType()));

  /** Some vendor marks need a dark-theme variant (`PickerVendorIcon.darkIcon`). */
  private readonly isDarkTheme = toSignal(
    this.themingService.theme$.pipe(map((theme) => theme === ThemeTypes.Dark)),
    { initialValue: false },
  );

  /** The vendor's logo on the direct-importer login screen. Absent for vendors with no icon. */
  protected readonly vendorIcon = computed<BitSvg | undefined>(() =>
    pickerIconFor(this.importType(), this.isDarkTheme()),
  );

  private readonly formatOptions = computed<ImportOption[]>(() =>
    pickerFormatsFor(this.importType())
      .map((id) => this.importService.getImportOption(id))
      .filter((option): option is ImportOption => option != null),
  );

  protected readonly acceptedFileTypes = computed(() =>
    dedupe(this.formatOptions().flatMap((option) => option.acceptedFileTypes)),
  );

  protected readonly pasteFormats = computed(() =>
    dedupe(this.formatOptions().flatMap((option) => option.pasteFormats)),
  );

  // Follows the selected format so the OS picker filter matches the hint.
  protected readonly fileAccept = computed(() =>
    (this.selectedFormat()?.acceptedFileTypes ?? this.acceptedFileTypes())
      .map((type) => `.${type}`)
      .join(","),
  );

  /** The extensions shown to the user: the selected format's (1Password's .1pux advertises only
   *  .1pux), else the vendor's union. */
  private readonly displayedFileTypes = computed<readonly string[]>(() => {
    const selected = this.selectedFormat();
    const picked = selected?.id === "1password1pux" ? ["1pux"] : selected?.acceptedFileTypes;
    return picked?.length ? picked : this.acceptedFileTypes();
  });

  protected readonly acceptedFileTypesHint = computed(() =>
    this.displayedFileTypes()
      .map((type) => `.${type}`)
      .join(", "),
  );
  protected readonly pasteFormatsHint = computed(() =>
    toHint(this.selectedFormat()?.pasteFormats, this.pasteFormats()),
  );

  private readonly importType$ = toObservable(this.importType);

  // Subscribes after init(), which discovers browsers on Desktop. `resolved` separates loading from failed.
  private readonly capabilities = toSignal(
    defer(() => this.importMetadataService.init()).pipe(
      switchMap(() => this.importMetadataService.metadata$(this.importType$)),
      // A rejected init() would make toSignal rethrow on every read and crash the template.
      catchError(() => of(undefined)),
      map((value) => ({ resolved: true, value })),
    ),
    { initialValue: { resolved: false, value: undefined } },
  );

  // Ignores the previous vendor's loaders until metadata$ re-emits after an importType() change.
  protected readonly isChromiumAvailable = computed(() => {
    const capabilities = this.capabilities().value;
    return (
      capabilities?.type === this.importType() && capabilities.loaders.includes(Loader.chromium)
    );
  });

  // Avoids flashing the manual UI for browser vendors while capabilities load.
  protected readonly capabilitiesPending = computed(
    () => this.vendor().isBrowser && !this.capabilities().resolved,
  );

  protected readonly isVendorDirectAvailable = computed(() => {
    const vendor = this.vendor();
    return (
      vendor.hasDirectImporter &&
      !vendor.isBrowser &&
      (this.clientType === ClientType.Desktop || this.clientType === ClientType.Browser)
    );
  });

  protected readonly hasAlternate = computed(
    () => this.isVendorDirectAvailable() || this.isChromiumAvailable(),
  );

  protected readonly defaultPrimaryMode = computed<ImportStrategy>(() => {
    if (this.isVendorDirectAvailable()) {
      return "direct";
    }
    if (this.isChromiumAvailable()) {
      return "chromium";
    }
    return "manual";
  });

  // `undefined` until the footer link is used
  private readonly primaryModeOverride = signal<ImportStrategy | undefined>(undefined);
  protected readonly primaryMode = computed<ImportStrategy>(
    () => this.primaryModeOverride() ?? this.defaultPrimaryMode(),
  );

  private readonly chromiumProfilesFor = computed<UpgradeImportType | undefined>(() =>
    this.primaryMode() === "chromium" ? this.importType() : undefined,
  );

  private readonly profilesResult = toSignal(
    toObservable(this.chromiumProfilesFor).pipe(
      switchMap((type) =>
        type
          ? defer(() => this.importMetadataService.getAvailableProfiles(type)).pipe(
              map((profiles) => ({
                resolved: true,
                profiles,
                error:
                  profiles.length === 0
                    ? this.i18nService.t("noBrowserProfilesFound")
                    : (undefined as string | undefined),
              })),
              catchError((error: unknown) => {
                this.logService.error("Error loading chromium profiles:", error);
                const message =
                  error instanceof Error ? error.message : this.i18nService.t("errorOccurred");
                return of({ resolved: true, profiles: [] as ImporterProfile[], error: message });
              }),
              startWith({
                resolved: false,
                profiles: [] as ImporterProfile[],
                error: undefined as string | undefined,
              }),
            )
          : of({
              resolved: true,
              profiles: [] as ImporterProfile[],
              error: undefined as string | undefined,
            }),
      ),
    ),
    {
      initialValue: {
        resolved: false,
        profiles: [] as ImporterProfile[],
        error: undefined as string | undefined,
      },
    },
  );

  protected readonly profiles = computed(() => this.profilesResult().profiles);
  protected readonly profilesError = computed(() => this.profilesResult().error);
  // requestBrowserAccess can block on an OS permission prompt; avoids an empty select meanwhile.
  protected readonly profilesPending = computed(
    () => this.primaryMode() === "chromium" && !this.profilesResult().resolved,
  );

  protected readonly directStep = signal<DirectStep>("intro");

  /** The running Keeper login and import, started by submit() without awaiting it. */
  private readonly keeperLogin = signal<Promise<void>>(Promise.resolve());

  /** The running LastPass login and import, started by submit() without awaiting it. */
  private readonly lastPassLogin = signal<Promise<void>>(Promise.resolve());

  /** The running 1Password login and import, started by submit() without awaiting it. */
  private readonly onePasswordLogin = signal<Promise<void>>(Promise.resolve());

  /** A direct importer is writing the vault, so there is nothing left to cancel. */
  protected readonly directImporting = computed(
    () =>
      this.keeperUi.importing() || this.lastPassUi.importing() || this.onePasswordUi.importing(),
  );

  /** Continue shows its spinner while a direct-import request is in flight. */
  protected readonly directBusy = computed(
    () => this.keeperUi.busy() || this.lastPassUi.busy() || this.onePasswordUi.busy(),
  );

  // No initialValue: Continue stays blocked until this resolves. "error" (null account or failed
  // lookup) fails closed without blaming the org policy.
  private readonly personalOwnershipPolicyApplies = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) => {
        if (account == null) {
          return of("error" as const);
        }
        return this.policyService
          .policyAppliesToUser$(PolicyType.OrganizationDataOwnership, account.id)
          .pipe(
            catchError((error: unknown) => {
              this.logService.error("Error checking personal ownership policy:", error);
              return of("error" as const);
            }),
          );
      }),
    ),
  );

  // Read when the user presses Continue: whoever is active when the import ends may be someone else.
  private readonly activeUserId = toSignal(
    this.accountService.activeAccount$.pipe(map((account) => account?.id)),
  );

  protected readonly personalOwnershipPolicyPending = computed(
    () => this.personalOwnershipPolicyApplies() === undefined,
  );

  // Continue stays blocked until this resolves; "error" fails closed (see
  // blockedByPersonalOwnershipPolicy).
  private readonly destinations = toSignal(
    this.destinationService.destinations$.pipe(
      map((value): ImportDestinationsState => ({ status: "ready", value })),
      catchError((error: unknown) => {
        this.logService.error("Error loading import destinations:", errorName(error));
        return of<ImportDestinationsState>({ status: "error" });
      }),
    ),
    { initialValue: { status: "pending" } as ImportDestinationsState },
  );

  protected readonly destinationsPending = computed(() => this.destinations().status === "pending");

  /** True when the user has a location to choose, so the import runs after that choice. */
  private readonly hasDestinationStep = computed(() => {
    const destinations = this.destinations();
    return destinations.status === "ready" && destinations.value.hasStep;
  });

  // Single source for submit()'s gate and the button's [disabled].
  protected readonly continueBlocked = computed(
    () =>
      this.capabilitiesPending() ||
      this.profilesPending() ||
      this.personalOwnershipPolicyPending() ||
      this.destinationsPending() ||
      this.filePasswordCheckPending() ||
      this.keeperUi.waiting() ||
      this.lastPassUi.waiting() ||
      this.onePasswordUi.waiting() ||
      this.fileTypeUnsupported(),
  );

  protected readonly isKeeper = computed(() => this.importType() === "keeper");
  protected readonly isLastPass = computed(() => this.importType() === "lastpasscsv");
  protected readonly isOnePassword = computed(() => this.importType() === "1password");

  /** Replaces the generic required message. */
  private readonly masterPasswordRequiredValidator: ValidatorFn = (control) =>
    (control.value ?? "").length > 0
      ? null
      : { kdbxPasswordRequired: { message: this.i18nService.t("kdbxPasswordRequired") } };

  /** Replaces the generic required message. */
  private readonly filePasswordRequiredValidator: ValidatorFn = (control) =>
    (control.value ?? "").length > 0
      ? null
      : { filePasswordRequired: { message: this.i18nService.t("filePasswordRequired") } };

  /** Pasted content must look like the selected format (dropdown vendors only; the dropdown is
   *  never changed by what is pasted). Formats with no distinguishable shape never mismatch. Its
   *  message is the one shown when the content fails to parse. */
  private readonly pasteShapeValidator: ValidatorFn = (control: AbstractControl<string>) => {
    const selected = this.selectedFormat();
    const content = control.value ?? "";
    const expected = selected ? expectedPasteShapeFor(selected) : undefined;
    if (!expected || content.trim() === "" || detectPasteContentShape(content) === expected) {
      return null;
    }
    return {
      pasteContentFormatMismatch: {
        message: this.i18nService.t("importDataFormatInvalid"),
      },
    };
  };

  /** The accepted extensions as text, e.g. ".csv, .json, or .1pux". */
  private displayedFileTypesText(): string {
    return new Intl.ListFormat(this.document.documentElement.lang || undefined, {
      style: "long",
      type: "disjunction",
    }).format(this.displayedFileTypes().map((type) => `.${type}`));
  }

  // Unlike Validators.required, also rejects whitespace-only content.
  private readonly pasteContentRequiredValidator: ValidatorFn = (
    control: AbstractControl<string>,
  ) =>
    control.value == null || control.value.trim() === ""
      ? { pasteContentRequired: { message: this.i18nService.t("importPasteContentRequired") } }
      : null;

  private readonly fileRequiredValidator: ValidatorFn = (control: AbstractControl<File | null>) => {
    // Read before the check so the effect that revalidates tracks the selection.
    const types = this.displayedFileTypesText();
    return control.value == null
      ? { fileRequired: { message: this.i18nService.t("importFileRequired", types) } }
      : null;
  };

  /** The chosen file's extension must be one the selected format (else the vendor) accepts. The
   *  picker's accept filter is only advisory, so this is what actually blocks a wrong file. */
  private readonly fileTypeSupportedValidator: ValidatorFn = (
    control: AbstractControl<File | null>,
  ) => {
    // Read before the early return so the effect that revalidates tracks the selection.
    const accepted = this.selectedFormat()?.acceptedFileTypes ?? this.acceptedFileTypes();
    const file = control.value;
    if (file == null) {
      return null;
    }
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (accepted.includes(extension)) {
      return null;
    }
    return {
      fileTypeNotSupported: {
        message: this.i18nService.t("fileTypeNotSupportedV2", this.displayedFileTypesText()),
      },
    };
  };

  // What the SDK or a pre-check found wrong with the KeePass file or password. Validators, so that
  // revalidating on a selection change doesn't clear them; each clears when its value changes.
  private readonly kdbxFileError = signal<{ message: string; file: File | null } | undefined>(
    undefined,
  );
  // The SDK can't say whether the password or the key file was wrong, so the error holds both.
  private readonly kdbxPasswordError = signal<
    { message: string; password: string; keyFile: File | null } | undefined
  >(undefined);

  private readonly kdbxFileErrorValidator: ValidatorFn = (
    control: AbstractControl<File | null>,
  ) => {
    const error = this.kdbxFileError();
    return error != null && control.value === error.file
      ? { importContent: { message: error.message } }
      : null;
  };

  private readonly kdbxPasswordErrorValidator: ValidatorFn = (control: AbstractControl<string>) => {
    const error = this.kdbxPasswordError();
    return error != null &&
      control.value === error.password &&
      this.formGroup.controls.keyFile.value === error.keyFile
      ? { kdbxPasswordInvalid: { message: error.message } }
      : null;
  };

  protected readonly formGroup = this.formBuilder.group({
    // Custom validators first so their messages win; Validators.required kept so the asterisk renders.
    keeperEmail: [
      { value: "", disabled: true },
      [
        keeperEmailRequiredValidator(this.i18nService),
        Validators.required,
        keeperEmailFormatValidator(this.i18nService),
      ],
    ],
    keeperRegion: this.formBuilder.nonNullable.control<KeeperRegion>(KeeperRegion.Us),
    // Custom validators first so their messages win; Validators.required kept so the asterisk renders.
    lastPassEmail: [
      { value: "", disabled: true },
      [
        lastPassEmailRequiredValidator(this.i18nService),
        Validators.required,
        lastPassEmailFormatValidator(this.i18nService),
      ],
    ],
    includeSharedFolders: [false],
    // Custom validators first so their messages win; Validators.required kept so the asterisk renders.
    onePasswordEmail: [
      { value: "", disabled: true },
      [
        requiredWithMessage(this.i18nService.t("emailIsRequired")),
        Validators.required,
        trimmedEmailWithMessage(this.i18nService.t("enterValidEmailAddress")),
      ],
    ],
    onePasswordSignInAddress: [
      { value: "", disabled: true },
      [
        requiredWithMessage(this.i18nService.t("signInAddressIsRequired")),
        Validators.required,
        subdomainWithMessage(this.i18nService.t("enterValidSignInAddress")),
      ],
    ],
    onePasswordDomain: this.formBuilder.nonNullable.control<OnePasswordSignInDomain>("Global"),
    // Custom validator first so its message wins.
    kdbxPassword: [
      { value: "", disabled: true },
      [this.masterPasswordRequiredValidator, Validators.required, this.kdbxPasswordErrorValidator],
    ],
    keyFile: [{ value: null as File | null, disabled: true }],

    // Only for password-protected Bitwarden JSON.
    filePassword: [
      { value: "", disabled: true },
      [this.filePasswordRequiredValidator, Validators.required],
    ],

    profile: [{ value: "", disabled: true }, Validators.required],

    method: this.formBuilder.nonNullable.control<"file" | "paste">("file"),
    file: [null as File | null],
    fileContents: this.formBuilder.nonNullable.control(""),

    // See showFormatChoice().
    formatChoice: [{ value: null as ImportType | null, disabled: true }, Validators.required],
  });

  protected readonly method = toSignal(this.formGroup.controls.method.valueChanges, {
    initialValue: this.formGroup.controls.method.value,
  });

  private readonly chosenFile = toSignal(this.formGroup.controls.file.valueChanges, {
    initialValue: this.formGroup.controls.file.value,
  });
  protected readonly chosenFileName = computed(() => this.chosenFile()?.name);

  // The errors, not the status: a missing file and an unsupported one are both INVALID.
  private readonly fileErrors = toSignal(
    this.formGroup.controls.file.statusChanges.pipe(map(() => this.formGroup.controls.file.errors)),
    { initialValue: this.formGroup.controls.file.errors },
  );
  // A file of the wrong type can't be imported, so Continue waits for another.
  private readonly fileTypeUnsupported = computed(
    () => this.fileErrors()?.["fileTypeNotSupported"] != null,
  );

  // The file picked for this import. A direct or Chromium import ignores any file chosen earlier.
  private importedFile(): ImportedFile | undefined {
    const file = this.chosenFile();
    return this.primaryMode() === "manual" && this.method() === "file" && file != null
      ? { name: file.name }
      : undefined;
  }

  protected readonly pastedContent = toSignal(this.formGroup.controls.fileContents.valueChanges, {
    initialValue: this.formGroup.controls.fileContents.value,
  });

  /** Candidate formats: by extension (file mode) or content shape/sibling list (paste mode). */
  protected readonly candidateFormats = computed<ImportOption[]>(() => {
    if (this.method() === "paste") {
      const content = this.pastedContent();
      if (!content.trim()) {
        return [];
      }
      const candidates = this.formatOptions().filter((option) => option.pasteFormats.length > 0);
      if (!vendorSupportsPasteShapeNarrowing(this.importType())) {
        return candidates;
      }
      const shape = detectPasteContentShape(content);
      const narrowed = candidates.filter((option) => expectedPasteShapeFor(option) === shape);
      return narrowed.length > 0 ? narrowed : candidates;
    }

    // chosenFile(), not chosenFileName(): a same-named re-pick must still recompute.
    const extension = this.chosenFile()?.name.split(".").pop()?.toLowerCase();
    return extension
      ? this.formatOptions().filter((option) => option.acceptedFileTypes.includes(extension))
      : [];
  });

  protected readonly needsFormatDisambiguation = computed(() => this.candidateFormats().length > 1);

  protected readonly alwaysPromptFormat = computed(() =>
    pickerAlwaysPromptsFormat(this.importType()),
  );

  /** Shown on an extension collision, or always for always-prompt vendors. */
  protected readonly showFormatChoice = computed(
    () => this.needsFormatDisambiguation() || this.alwaysPromptFormat(),
  );

  /** Every sibling format, regardless of what was uploaded or pasted; paste mode excludes formats
   *  that can't be pasted. */
  protected readonly formatChoiceOptions = computed<ImportOption[]>(() => {
    const options = this.formatOptions();
    return this.method() === "paste"
      ? options.filter((option) => option.pasteFormats.length > 0)
      : options;
  });

  /** Primary extension (".1pif"), or the full name if it collides with another option's. */
  protected formatChoiceLabel(candidate: ImportOption): string {
    if (candidate.id === "1password1pux") {
      return candidate.acceptedFileTypes.map((extension) => `.${extension}`).join("/");
    }
    const extensionsFor = (option: ImportOption) =>
      this.method() === "paste" ? option.pasteFormats : option.acceptedFileTypes;
    const extensions = extensionsFor(candidate);
    if (extensions.length === 0) {
      return candidate.name;
    }
    const options = this.formatChoiceOptions();
    const sharesAnyExtension = extensions.some((extension) =>
      options.some(
        (option) => option.id !== candidate.id && extensionsFor(option).includes(extension),
      ),
    );
    return sharesAnyExtension ? candidate.name : `.${extensions[0]}`;
  }

  protected readonly formatChoiceItems = computed(() =>
    this.formatChoiceOptions().map((candidate) => ({
      id: candidate.id,
      label: this.formatChoiceLabel(candidate),
    })),
  );

  private readonly formatChoice = toSignal(this.formGroup.controls.formatChoice.valueChanges, {
    initialValue: this.formGroup.controls.formatChoice.value,
  });

  private readonly selectedFormat = computed<ImportOption | undefined>(() =>
    this.formatChoiceActive()
      ? this.formatOptions().find((option) => option.id === this.formatChoice())
      : undefined,
  );

  /** Distinguishes "nothing chosen yet" from "chose something matching no format". */
  private readonly hasAttemptedContent = computed(() =>
    this.method() === "paste" ? this.pastedContent().trim().length > 0 : this.chosenFile() != null,
  );

  /** Set by the effect below so the template and the control's enabled state can't diverge. */
  protected readonly formatChoiceActive = signal(false);

  protected readonly resolvedFormat = computed<ImportType | undefined>(() => {
    const candidates = this.candidateFormats();
    if (this.formatChoiceActive()) {
      // The dropdown decides; what was uploaded never does. An extension matching none of this
      // vendor's formats is still unsupported, whatever is selected.
      return candidates.length === 0 && this.hasAttemptedContent()
        ? undefined
        : (this.formatChoice() ?? undefined);
    }
    if (candidates.length === 1) {
      return candidates[0].id as ImportType;
    }
    if (candidates.length > 1) {
      return this.formatChoice() ?? undefined;
    }
    return undefined;
  });

  protected readonly activeInstructions = computed<ImportOption>(() => {
    const resolved = this.resolvedFormat();
    if (!resolved) {
      return this.vendor();
    }
    const option = this.formatOptions().find((option) => option.id === resolved);
    if (!option || (!option.instructionLink && !option.instructionKey)) {
      return this.vendor();
    }
    return option;
  });

  // kdbx can't be pasted, so this only resolves in file mode.
  protected readonly needsKdbxCredentials = computed(() => this.resolvedFormat() === "keepasskdbx");

  // Starts hidden behind an "Add key file" link — most kdbx imports don't need it.
  protected readonly showKeyFile = signal(false);

  // Peeks a chosen bitwardenjson file to detect password protection before Continue. "pending"
  // holds Continue until the read settles.
  private readonly filePasswordCheck = toSignal(
    toObservable(this.chosenFile).pipe(
      switchMap((file) => {
        // resolvedFormat(), not importType(): the Bitwarden card also covers CSV, which can't be JSON-parsed.
        if (this.resolvedFormat() !== "bitwardenjson" || file == null) {
          return of("not-protected" as const);
        }
        return defer(() => readImportFileContents("bitwardenjson", file)).pipe(
          map((contents) =>
            isPasswordProtected(JSON.parse(contents))
              ? ("protected" as const)
              : ("not-protected" as const),
          ),
          startWith("pending" as const),
          catchError((error: unknown) => {
            // Name only: JSON.parse's message embeds file content.
            this.logService.error(
              "Error peeking at chosen file for password protection:",
              error instanceof Error ? error.name : "unknown error",
            );
            return of("not-protected" as const);
          }),
        );
      }),
    ),
    { initialValue: "not-protected" as const },
  );

  protected readonly filePasswordCheckPending = computed(
    () => this.filePasswordCheck() === "pending",
  );

  // File mode only: a method switch keeps the chosen file, so without this check the field would
  // stay enabled but unrendered in paste mode and block submit.
  private readonly isFilePasswordProtected = computed(
    () =>
      this.method() === "file" &&
      this.resolvedFormat() === "bitwardenjson" &&
      this.filePasswordCheck() === "protected",
  );

  // Set by Continue, so the password card replaces the upload card then and not on file pick.
  private readonly filePasswordRequested = signal(false);

  private readonly continueAttempted = signal(false);

  protected readonly needsFilePassword = computed(
    () => this.isFilePasswordProtected() && this.filePasswordRequested(),
  );

  /** False on any page reached from step 2's first one, where Back starts step 2 over instead of
   *  leaving it. */
  private readonly atStepStart = computed(
    () =>
      this.primaryModeOverride() === undefined &&
      this.directStep() === "intro" &&
      !this.keeperUi.loginActive() &&
      !this.lastPassUi.loginActive() &&
      !this.onePasswordUi.loginActive() &&
      !this.needsFilePassword(),
  );

  /** An always-prompt vendor's selection per method, so file, paste, file restores it even though
   *  paste can't offer every format (kdbx). */
  private readonly formatChoiceByMethod = new Map<"file" | "paste", ImportType | null>();

  constructor() {
    this.keeperUi.registerStartOver(() => this.startOver());
    this.lastPassUi.registerStartOver(() => this.startOver());
    this.destroyRef.onDestroy(() => {
      this.keeperUi.registerStartOver(undefined);
      this.keeperUi.leave();
      this.lastPassUi.registerStartOver(undefined);
      this.lastPassUi.leave();
      this.onePasswordUi.leave();
    });

    let previousMethod = this.formGroup.controls.method.value;
    this.formGroup.controls.method.valueChanges.pipe(takeUntilDestroyed()).subscribe((method) => {
      this.formatChoiceByMethod.set(previousMethod, this.formGroup.controls.formatChoice.value);
      previousMethod = method;
      this.filePasswordRequested.set(false);
      // An always-prompt vendor's selection is the user's and survives the switch; the seeding
      // effect replaces it only if the new method can't offer it (kdbx can't be pasted).
      if (!this.alwaysPromptFormat()) {
        this.formGroup.controls.formatChoice.reset(null);
      } else {
        const remembered = this.formatChoiceByMethod.get(method);
        if (remembered != null) {
          this.formGroup.controls.formatChoice.setValue(remembered);
        }
      }
      // Not reset(): the file and pasted content survive the switch.
      this.continueAttempted.set(false);
      this.formGroup.controls.file.markAsUntouched();
      this.formGroup.controls.fileContents.markAsUntouched();
    });

    // bit-file-upload touches on blur, which opening the native picker triggers.
    this.formGroup.controls.file.events
      .pipe(
        filter((event) => event instanceof TouchedChangeEvent && event.touched),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        if (!this.continueAttempted() && this.formGroup.controls.file.value == null) {
          this.formGroup.controls.file.markAsUntouched();
        }
      });

    // Blur from clicking the shared-folders checkbox would show the error and shift it mid-click.
    this.formGroup.controls.lastPassEmail.events
      .pipe(
        filter((event) => event instanceof TouchedChangeEvent && event.touched),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        if (!this.continueAttempted()) {
          this.formGroup.controls.lastPassEmail.markAsUntouched();
        }
      });

    // For a dropdown shown only because an upload collided: first pick keeps a still-valid
    // pre-file answer; replacing a file always resets it. An always-prompt vendor's selection is
    // never touched by an upload.
    let previousFile: File | null = null;
    this.formGroup.controls.file.valueChanges.pipe(takeUntilDestroyed()).subscribe((file) => {
      // bit-file-upload touches before it sets the value, so the handler above undid that touch.
      if (file != null) {
        this.formGroup.controls.file.markAsTouched();
      }
      this.filePasswordRequested.set(false);
      const current = this.formGroup.controls.formatChoice.value;
      const keepCurrent =
        previousFile == null && this.candidateFormats().some((option) => option.id === current);
      if (!keepCurrent && !this.alwaysPromptFormat()) {
        this.formGroup.controls.formatChoice.reset(null);
      }
      if (previousFile != null && previousFile !== file) {
        // Identity check: valueChanges can re-emit the same File. reset() also clears stale errors.
        this.formGroup.controls.kdbxPassword.reset("");
        this.formGroup.controls.keyFile.setValue(null);
        this.showKeyFile.set(false);
        this.formGroup.controls.filePassword.reset("");
      }
      previousFile = file;
    });

    // Resets only when the candidate set changes. Never keeps a pre-content pick, which would
    // always look valid and silently answer the disambiguation.
    let previousCandidateIds: string | null = null;
    this.formGroup.controls.fileContents.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      const currentCandidateIds = this.candidateFormats()
        .map((option) => option.id)
        .join(",");
      if (currentCandidateIds !== previousCandidateIds && !this.alwaysPromptFormat()) {
        this.formGroup.controls.formatChoice.reset(null);
      }
      previousCandidateIds = currentCandidateIds;
    });

    effect(() => {
      const onCredentialsStep =
        this.primaryMode() === "direct" && this.directStep() === "credentials";
      const keeperActive = onCredentialsStep && this.isKeeper();
      const lastPassActive = onCredentialsStep && this.isLastPass();
      const onePasswordActive = onCredentialsStep && this.isOnePassword();
      setEnabled(this.formGroup.controls.keeperEmail, keeperActive);
      setEnabled(this.formGroup.controls.keeperRegion, keeperActive);
      setEnabled(this.formGroup.controls.lastPassEmail, lastPassActive);
      setEnabled(this.formGroup.controls.includeSharedFolders, lastPassActive);
      setEnabled(this.formGroup.controls.onePasswordEmail, onePasswordActive);
      setEnabled(this.formGroup.controls.onePasswordSignInAddress, onePasswordActive);
      setEnabled(this.formGroup.controls.onePasswordDomain, onePasswordActive);
    });

    effect(() => {
      const active = this.primaryMode() === "chromium";
      setEnabled(this.formGroup.controls.profile, active);
      if (!active) {
        this.formGroup.controls.profile.reset("");
      }
    });

    effect(() => {
      const error = this.profilesError();
      if (error) {
        void this.liveAnnouncer.announce(error, "assertive");
      }
    });

    effect(() => {
      const manualActive = this.primaryMode() === "manual";
      setEnabled(this.formGroup.controls.method, manualActive);
      setEnabled(this.formGroup.controls.file, manualActive);
      setEnabled(this.formGroup.controls.fileContents, manualActive);
    });

    effect(() => {
      const fileRequired = this.method() === "file";
      this.formGroup.controls.file.setValidators(
        fileRequired
          ? [
              this.fileRequiredValidator,
              Validators.required,
              this.fileTypeSupportedValidator,
              this.kdbxFileErrorValidator,
            ]
          : [],
      );
      this.formGroup.controls.file.updateValueAndValidity();
    });

    // Validators.required kept so the required asterisk still renders.
    effect(() => {
      const pasteRequired = this.method() === "paste";
      this.formGroup.controls.fileContents.setValidators(
        pasteRequired
          ? [this.pasteContentRequiredValidator, Validators.required, this.pasteShapeValidator]
          : [],
      );
      this.formGroup.controls.fileContents.updateValueAndValidity();
    });

    effect(() => {
      const active = this.needsKdbxCredentials();
      setEnabled(this.formGroup.controls.kdbxPassword, active);
      setEnabled(this.formGroup.controls.keyFile, active && this.showKeyFile());
      if (!active) {
        this.showKeyFile.set(false);
        this.formGroup.controls.kdbxPassword.reset("");
        this.formGroup.controls.keyFile.setValue(null);
      }
    });

    effect(() => {
      const active = this.needsFilePassword();
      setEnabled(this.formGroup.controls.filePassword, active);
      if (!active) {
        this.formGroup.controls.filePassword.reset("");
      }
    });

    // "polite": informational, unlike profilesError.
    effect(() => {
      if (this.needsFilePassword()) {
        void this.liveAnnouncer.announce(this.i18nService.t("filePassword"), "polite");
      }
    });

    let previousImportType: UpgradeImportType | undefined;
    effect(() => {
      const current = this.importType();
      const isRealChange = previousImportType !== undefined && previousImportType !== current;
      previousImportType = current;
      if (!isRealChange) {
        return;
      }

      this.startOver();
    });

    // Declared last so it seeds after the importType() reset effect.
    effect(() => {
      const active = this.primaryMode() === "manual" && this.showFormatChoice();
      this.formatChoiceActive.set(active);
      setEnabled(this.formGroup.controls.formatChoice, active);
      if (!active) {
        this.formGroup.controls.formatChoice.reset(null);
        return;
      }
      // A dropdown shown only because an upload collided has no default to seed; an always-prompt
      // vendor's dropdown is always seeded and keeps its selection across uploads.
      if (this.needsFormatDisambiguation() && !this.alwaysPromptFormat()) {
        return;
      }
      const options = this.formatChoiceOptions();
      const current = this.formGroup.controls.formatChoice.value;
      if (!options.some((option) => option.id === current)) {
        this.formGroup.controls.formatChoice.setValue((options[0]?.id as ImportType) ?? null);
      }
    });

    // A KeePass import the location step handed back after the SDK rejected it. Taken once, and
    // restored after the effect above has shown and seeded the format choice.
    // The password error depends on the key file too, so choosing or removing one revalidates it.
    this.formGroup.controls.keyFile.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.formGroup.controls.kdbxPassword.updateValueAndValidity());

    let returned = this.stagingService.takeFileStepReturn();
    this.destroyRef.onDestroy(() => this.zeroFileStepReturn(returned));
    effect(() => {
      if (returned == null) {
        return;
      }
      const offered = this.formatOptions().some((option) => option.id === returned!.format);
      if (offered && !this.formatChoiceActive()) {
        return;
      }
      const state = returned;
      returned = undefined;
      untracked(() => (offered ? this.restoreFileStep(state) : this.zeroFileStepReturn(state)));
    });

    let onePasswordReturn = this.stagingService.takeOnePasswordStepReturn();
    effect(() => {
      if (onePasswordReturn == null || !this.isOnePassword() || this.primaryMode() !== "direct") {
        return;
      }
      const state = onePasswordReturn;
      onePasswordReturn = undefined;
      untracked(() => this.restoreOnePasswordStep(state));
    });
  }

  // The copy only gives File the type it takes; File copies it again, so it is zeroed straight away.
  private fileFromBytes(bytes: Uint8Array, name: string): File {
    const copy = new Uint8Array(bytes);
    const file = new File([copy], name);
    copy.fill(0);
    return file;
  }

  private zeroFileStepReturn(returned: FileStepReturn | undefined): void {
    returned?.file.bytes.fill(0);
    returned?.keyFile?.bytes.fill(0);
  }

  private restoreFileStep(returned: FileStepReturn): void {
    const controls = this.formGroup.controls;
    // File copies the bytes, so the held ones are zeroed as soon as it is built.
    const file = this.fileFromBytes(returned.file.bytes, returned.file.name);
    const keyFile = returned.keyFile
      ? this.fileFromBytes(returned.keyFile.bytes, returned.keyFile.name)
      : null;
    this.zeroFileStepReturn(returned);

    controls.method.setValue("file");
    controls.file.setValue(file);
    controls.formatChoice.setValue(returned.format);
    controls.kdbxPassword.setValue(returned.password);
    if (keyFile != null) {
      this.showKeyFile.set(true);
      controls.keyFile.setValue(keyFile);
    }
    this.showKdbxFailure(returned.error);
  }

  protected onBack(): void {
    if (this.directImporting()) {
      return;
    }
    if (this.atStepStart()) {
      this.back.emit();
      return;
    }
    this.afterLeaveConfirmed(() => this.startOver());
  }

  protected toggleToManual(): void {
    if (this.directImporting()) {
      return;
    }
    this.afterLeaveConfirmed(() => {
      this.keeperUi.leave();
      this.lastPassUi.leave();
      this.onePasswordUi.leave();
      this.primaryModeOverride.set("manual");
      this.directStep.set("intro");
      // touched survives disable/enable; clear it to avoid a stale error.
      this.continueAttempted.set(false);
      this.formGroup.controls.file.markAsUntouched();
      this.formGroup.controls.fileContents.markAsUntouched();
    });
  }

  /** Runs `action` at once, or once the user confirms cancelling a request sent to their device. */
  private afterLeaveConfirmed(action: () => void): void {
    if (!this.keeperUi.leaveNeedsConfirm()) {
      action();
      return;
    }
    void this.keeperUi.confirmLeave().then((confirmed) => {
      // The approval can land while the dialog is open; once importing there is nothing to cancel.
      if (confirmed && !this.directImporting()) {
        action();
      }
    });
  }

  /** Step 2 as first shown: the default mode's first page, with nothing filled in or chosen. */
  private startOver(): void {
    this.keeperUi.leave();
    this.lastPassUi.leave();
    this.onePasswordUi.leave();
    this.primaryModeOverride.set(undefined);
    this.directStep.set("intro");
    this.showKeyFile.set(false);
    this.formGroup.reset({
      keeperEmail: "",
      keeperRegion: KeeperRegion.Us,
      lastPassEmail: "",
      includeSharedFolders: false,
      onePasswordEmail: "",
      onePasswordSignInAddress: "",
      onePasswordDomain: "Global",
      profile: "",
      method: "file",
      file: null,
      fileContents: "",
      kdbxPassword: "",
      keyFile: null,
      filePassword: "",
      formatChoice: null,
    });
    this.formatChoiceByMethod.clear();
  }

  protected toggleToAlternate(): void {
    this.primaryModeOverride.set(undefined);
    this.directStep.set("intro");
    this.formGroup.controls.profile.markAsUntouched();
  }

  protected continueFromIntro(): void {
    // touched survives disable/enable; clear it to avoid a stale error.
    this.formGroup.controls.keeperEmail.markAsUntouched();
    this.formGroup.controls.lastPassEmail.markAsUntouched();
    this.formGroup.controls.onePasswordEmail.markAsUntouched();
    this.formGroup.controls.onePasswordSignInAddress.markAsUntouched();
    this.continueAttempted.set(false);
    this.directStep.set("credentials");
  }

  protected addKeyFile(): void {
    this.showKeyFile.set(true);
  }

  // Read once per Continue: the gate and the staging-or-importing choice below must agree, and
  // `destinations` can re-emit during the awaits in between.
  private readonly stagesImport = signal(false);

  protected async onContinue(): Promise<void> {
    this.stagesImport.set(this.hasDestinationStep());
    if (this.blockedByPersonalOwnershipPolicy()) {
      return;
    }

    const userId = this.activeUserId();
    if (userId == null) {
      return;
    }

    let outcome: ImportOutcome;
    try {
      outcome = await this.runImport();
    } catch (error) {
      this.logService.error("Import failed:", errorName(error));
      if (this.showImportError(error)) {
        return;
      }
      // The dialog reads .message; an unmapped SDK rejection may not be an Error.
      this.dialogService.open(ImportErrorDialogComponent, {
        data: error instanceof Error ? error : new Error(String(error)),
      });
      return;
    }

    if (outcome.kind === "cancelled") {
      return;
    }

    // A staged outcome has nothing to report yet: the location screen imports and reports then.
    if (outcome.kind !== "staged") {
      await presentImportOutcome(
        outcome,
        {
          syncService: this.syncService,
          logService: this.logService,
          presenter: this.presenter,
        },
        { userId, file: this.importedFile() },
      );
    }

    this.continue.emit();
  }

  // Errors with a place of their own: a toast, or inline on the field holding the content. The
  // rest open the error dialog.
  private showImportError(error: unknown): boolean {
    if (!(error instanceof ImportResultError)) {
      return false;
    }
    switch (error.errorKey) {
      case ImportResultErrorKey.AccountMismatch:
        return this.showErrorToast("importAccountMismatchError");
      case ImportResultErrorKey.EncryptedUnsupported:
        return this.showErrorToast("unsupportedEncryptedImport");
      case ImportResultErrorKey.TooMuchData:
        return this.showErrorToast("importTooMuchData");
      case ImportResultErrorKey.NothingImported:
        return this.primaryMode() === "manual" && this.showErrorToast("importFileEmpty");
      case ImportResultErrorKey.InvalidFormat:
        return this.showContentError("importDataFormatInvalid");
      case ImportResultErrorKey.InvalidStructure:
        return this.showContentError("importFileStructureInvalid");
      default:
        return false;
    }
  }

  private showErrorToast(key: string): true {
    this.toastService.showToast({
      variant: "error",
      title: undefined,
      message: this.i18nService.t(key),
    });
    return true;
  }

  // The pasted text or chosen file stays as it is; a direct import has no such field.
  private showContentError(key: string): boolean {
    if (this.primaryMode() !== "manual") {
      return false;
    }
    const control =
      this.method() === "paste"
        ? this.formGroup.controls.fileContents
        : this.formGroup.controls.file;
    control.setErrors({ importContent: { message: this.i18nService.t(key) } });
    control.markAsTouched();
    return true;
  }

  // Pending and "error" both block, without blaming the org policy. A failed destination lookup
  // blocks too, since it is also how the policy's effect on the available locations is known.
  private blockedByPersonalOwnershipPolicy(): boolean {
    const policyApplies = this.personalOwnershipPolicyApplies();
    const destinations = this.destinations();
    if (policyApplies === false && destinations.status !== "error") {
      return false;
    }
    // The policy only forbids the personal vault: block only when there is no other location.
    if (policyApplies === true && this.stagesImport()) {
      return false;
    }

    this.toastService.showToast({
      variant: "error",
      title: undefined,
      message: this.i18nService.t(
        policyApplies === true && destinations.status === "ready"
          ? "personalOwnershipPolicyInEffectImports"
          : "errorOccurred",
      ),
    });
    return true;
  }

  private stage(staged: StagedImport): ImportOutcome {
    this.stagingService.stage(staged);
    return { kind: "staged" };
  }

  /** For a result parsed elsewhere (Keeper): stages it for the user to choose a location, or
   *  imports it straight away when there is no location to choose. */
  private async finishParsed(result: ImportResult): Promise<ImportOutcome> {
    if (this.stagesImport()) {
      this.importService.validateParsed(result);
      return this.stage({ kind: "parsed", importType: this.importType(), result });
    }
    return {
      kind: "imported",
      result: await this.importService.importImportResult(result, undefined, undefined, false),
    };
  }

  private async runImport(): Promise<ImportOutcome> {
    if (this.primaryMode() === "direct") {
      if (this.isKeeper()) {
        return this.injector
          .get(KeeperDirectImportRunner)
          .run(
            this.formGroup.controls.keeperEmail,
            this.formGroup.controls.keeperRegion,
            (result) => this.finishParsed(result),
          );
      }
      if (this.isLastPass()) {
        return this.injector
          .get(LastPassDirectImportRunner)
          .run(
            this.formGroup.controls.lastPassEmail,
            this.formGroup.controls.includeSharedFolders,
            (csv) => this.runGenericImport("lastpasscsv", csv),
          );
      }
      if (this.isOnePassword()) {
        const controls = this.formGroup.controls;
        return this.injector.get(OnePasswordDirectImportRunner).run(
          {
            email: controls.onePasswordEmail,
            subdomain: controls.onePasswordSignInAddress,
            domain: controls.onePasswordDomain,
          },
          { stagesImport: this.stagesImport(), stage: (staged) => this.stage(staged) },
        );
      }
      // Direct vendor with no handler wired up.
      throw new Error(`No direct-import handler is wired up for vendor: ${this.importType()}`);
    }
    if (this.primaryMode() === "chromium") {
      return this.runChromiumImport();
    }
    return this.runManualImport();
  }

  private async runChromiumImport(): Promise<ImportOutcome> {
    const logins = await this.importMetadataService.getChromiumLogins(
      this.importType(),
      this.formGroup.controls.profile.value!,
    );

    const csvResult = chromiumLoginsToCsv(logins);
    if ("errorKey" in csvResult) {
      if (csvResult.errorKey === "errorOccurred") {
        this.logService.error("Chromium importer failure:", csvResult.failureDetail);
      }
      throw new Error(this.i18nService.t(csvResult.errorKey));
    }

    return this.runGenericImport(this.importType(), csvResult.csv);
  }

  private unresolvedImportMessageKey(): string {
    if (this.candidateFormats().length > 1) {
      return "selectFormat";
    }
    if (this.method() === "paste") {
      return "pasteContentRequired";
    }
    return this.chosenFileName() != null ? "selectFileUnsupportedType" : "selectFile";
  }

  private async runManualImport(): Promise<ImportOutcome> {
    const format = this.resolvedFormat();
    if (format == null) {
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("errorOccurred"),
        message: this.i18nService.t(this.unresolvedImportMessageKey()),
      });
      return { kind: "cancelled" };
    }

    if (this.filePasswordCheckPending()) {
      // Defensive: submit() already gates on continueBlocked().
      return { kind: "cancelled" };
    }

    if (this.importService.getImportOption(format)?.sdk != null) {
      return this.runSdkImport(format);
    }

    // Read before the await: the peek can resolve mid-await and reset filePassword.
    const needsPassword = this.needsFilePassword();
    const password = this.formGroup.controls.filePassword.value ?? "";

    const contents =
      this.method() === "paste" ? this.pastedContent() : await this.readChosenFileContents(format);

    if (!format.startsWith("bitwarden") && isBitwardenEncryptedJson(contents)) {
      throw new ImportResultError(
        this.i18nService.t("unsupportedEncryptedImport"),
        ImportResultErrorKey.EncryptedUnsupported,
      );
    }

    if (needsPassword) {
      return this.runFilePasswordProtectedImport(format, contents, password);
    }

    return this.runGenericImport(format, contents);
  }

  /** Uses the inline password; a wrong one is shown inline, not in the error dialog. */
  private async runFilePasswordProtectedImport(
    format: ImportType,
    contents: string,
    password: string,
  ): Promise<ImportOutcome> {
    try {
      return await this.runGenericImport(format, contents, () => Promise.resolve(password));
    } catch (error) {
      if (
        error instanceof ImportResultError &&
        error.errorKey === ImportResultErrorKey.InvalidFilePassword
      ) {
        this.formGroup.controls.filePassword.setErrors({
          invalidFilePassword: { message: this.i18nService.t("filePasswordInvalidV2") },
        });
        this.formGroup.controls.filePassword.markAsTouched();
        return { kind: "cancelled" };
      }
      throw error;
    }
  }

  // Caller guarantees a chosen file exists here; unreadable content throws errorReadingFile.
  private async readChosenFileContents(format: ImportType): Promise<string> {
    const file = this.chosenFile()!;
    let contents: string;
    try {
      contents = await readImportFileContents(format, file);
    } catch (error) {
      this.logService.error("Error reading the import file:", errorName(error));
      throw new Error(this.i18nService.t("errorReadingFile"));
    }
    if (contents.trim() === "") {
      throw new ImportResultError(
        this.i18nService.t("importFileEmpty"),
        ImportResultErrorKey.NothingImported,
      );
    }
    return contents;
  }

  private async runSdkImport(format: ImportType): Promise<ImportOutcome> {
    const file = this.chosenFile();
    if (file == null) {
      // Defensive: unreachable through the UI.
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("errorOccurred"),
        message: this.i18nService.t("selectFile"),
      });
      return { kind: "cancelled" };
    }

    // The SDK's only importer today is KeePass, and it neither says nor can be asked what is wrong
    // with a file before the destination is known, so what can be told here is told here.
    const isKdbx = format === "keepasskdbx";
    const tooLarge = isKdbx ? kdbxSizeFailure(file.size) : undefined;
    if (tooLarge != null) {
      this.showKdbxFailure(tooLarge);
      return { kind: "cancelled" };
    }

    const fileBytes = new Uint8Array(await file.arrayBuffer());
    if (fileBytes.length === 0) {
      throw new ImportResultError(
        this.i18nService.t("importFileEmpty"),
        ImportResultErrorKey.NothingImported,
      );
    }

    const notKdbx = isKdbx ? kdbxSignatureFailure(fileBytes) : undefined;
    if (notKdbx != null) {
      this.showKdbxFailure(notKdbx);
      return { kind: "cancelled" };
    }

    const credentials = await this.collectSdkCredentials(
      this.importService.getImportOption(format)?.sdk?.credentialKind,
    );
    if (credentials == null) {
      // Credentials dialog dismissed.
      return { kind: "cancelled" };
    }

    // The SDK parses and writes in one call, so it runs on the location screen with what was
    // collected here.
    if (this.stagesImport()) {
      return this.stage({
        kind: "sdk",
        format,
        file: fileBytes,
        credentials,
        importedFile: this.importedFile(),
      });
    }

    try {
      const sdkSummary = await this.importService.importWithSdk(
        format,
        fileBytes,
        credentials,
        undefined,
        undefined,
        false,
      );
      if (isEmptySdkSummary(sdkSummary)) {
        this.showErrorToast("importFileEmpty");
        return { kind: "cancelled" };
      }
      return { kind: "importedWithSdk", sdkSummary };
    } catch (error) {
      // Mirrors legacy's SDK error mapping.
      this.logService.error("SDK importer error:", errorName(error));
      const messageKey = this.importService.sdkErrorMessageKey(format, error);
      // Only the kdbx importer maps to these keys; shown inline.
      const failure = kdbxFailureFor(messageKey);
      if (failure != null) {
        this.showKdbxFailure(failure);
        return { kind: "cancelled" };
      }
      throw messageKey != null ? new Error(this.i18nService.t(messageKey)) : error;
    }
  }

  private showKdbxFailure(failure: KdbxFailure): void {
    const message = this.i18nService.t(failure.messageKey, failure.args?.[0]);
    if (failure.field === "kdbxPassword") {
      const control = this.formGroup.controls.kdbxPassword;
      this.kdbxPasswordError.set({
        message,
        password: control.value ?? "",
        keyFile: this.formGroup.controls.keyFile.value,
      });
      control.updateValueAndValidity();
      control.markAsTouched();
    } else {
      const control = this.formGroup.controls.file;
      this.kdbxFileError.set({ message, file: control.value });
      control.updateValueAndValidity();
      control.markAsTouched();
    }
  }

  /** Dispatches on the format's declared SDK credential kind, matching legacy's own logic. */
  private async collectSdkCredentials(
    kind: CredentialKind | undefined,
  ): Promise<SdkImportCredentials | null> {
    switch (kind) {
      case CredentialKind.none:
        return { kind: "none" };
      case CredentialKind.password: {
        const password = await this.promptForPassword();
        return password === "" ? null : { kind: "password", password };
      }
      case CredentialKind.passwordWithKeyFile: {
        const keyFile = this.formGroup.controls.keyFile.value;
        return {
          kind: "passwordWithKeyFile",
          password: this.formGroup.controls.kdbxPassword.value ?? "",
          keyFile: keyFile ? new Uint8Array(await keyFile.arrayBuffer()) : null,
          keyFileName: keyFile?.name,
        };
      }
      default:
        // SDK credential kind with no collector wired up.
        throw new Error(`No SDK credential collector is wired up for kind: ${kind}`);
    }
  }

  private async promptForPassword(): Promise<string> {
    const dialog = this.dialogService.open<string>(FilePasswordPromptComponent, {
      ariaModal: true,
    });
    return (await firstValueFrom(dialog.closed)) ?? "";
  }

  private async runGenericImport(
    format: UpgradeImportType,
    contents: string,
    promptForPassword_callback: () => Promise<string> = () => this.promptForPassword(),
  ): Promise<ImportOutcome> {
    // Kept for the location screen, which parses again and must not ask for it twice.
    let filePassword: string | null = null;
    const importer = this.importService.getImporter(
      format,
      async () => (filePassword = await promptForPassword_callback()),
      undefined,
    );
    if (importer == null) {
      throw new Error(this.i18nService.t("selectFormat"));
    }

    if (this.stagesImport()) {
      let result: ImportResult | undefined;
      try {
        result = await this.importService.parse(importer, contents);
      } catch (error) {
        // An organization's encrypted export needs that organization's key, which the location
        // screen has once one is chosen.
        if (!(
          error instanceof ImportResultError &&
          error.errorKey === ImportResultErrorKey.AccountMismatch
        )) {
          throw error;
        }
      }
      return this.stage({
        kind: "file",
        importType: this.importType(),
        format,
        contents,
        filePassword,
        itemTypeCounts: result == null ? undefined : countCipherTypes(result.ciphers),
        importedFile: this.importedFile(),
      });
    }

    return {
      kind: "imported",
      result: await this.importService.import(importer, contents, undefined, undefined, false),
    };
  }

  protected readonly submit = async (): Promise<void> => {
    if (this.continueBlocked()) {
      return;
    }
    if (this.primaryMode() === "direct" && this.directStep() === "intro") {
      this.continueFromIntro();
      return;
    }
    if (this.keeperUi.loginActive()) {
      this.keeperUi.answer();
      return;
    }
    if (this.lastPassUi.loginActive()) {
      this.lastPassUi.answer();
      return;
    }
    if (this.onePasswordUi.loginActive()) {
      this.onePasswordUi.answer();
      return;
    }

    // Clears a stale login-failure error while still re-running the real validators.
    this.formGroup.controls.keeperEmail.updateValueAndValidity();
    this.formGroup.controls.lastPassEmail.updateValueAndValidity();
    this.formGroup.controls.onePasswordEmail.updateValueAndValidity();
    this.formGroup.controls.onePasswordSignInAddress.updateValueAndValidity();

    this.continueAttempted.set(true);
    if (this.formGroup.invalid) {
      this.formGroup.markAllAsTouched();
      return;
    }
    if (this.isFilePasswordProtected() && !this.filePasswordRequested()) {
      this.filePasswordRequested.set(true);
      return;
    }
    if (this.primaryMode() === "direct" && this.isKeeper()) {
      // Not awaited: the login is interactive, so holding bitSubmit's pending state would keep
      // Continue spinning and disable Back for its whole duration.
      this.keeperLogin.set(this.runKeeperLogin());
      return;
    }
    if (this.primaryMode() === "direct" && this.isLastPass()) {
      // Not awaited, for the same reason as Keeper's.
      this.lastPassLogin.set(this.runLastPassLogin());
      return;
    }
    if (this.primaryMode() === "direct" && this.isOnePassword()) {
      // Not awaited, for the same reason as Keeper's.
      this.onePasswordLogin.set(this.runOnePasswordLogin());
      return;
    }
    await this.onContinue();
  };

  /** Keeps the card busy from Continue until the import ends, however it ends. */
  private async runKeeperLogin(): Promise<void> {
    const session = this.keeperUi.begin();
    try {
      await this.onContinue();
    } catch (error) {
      this.logService.error("Keeper import failed:", errorName(error));
    } finally {
      this.keeperUi.end(session);
    }
  }

  /** Keeps the card busy from Continue until the import ends, however it ends. */
  private async runLastPassLogin(): Promise<void> {
    const session = this.lastPassUi.begin();
    try {
      await this.onContinue();
    } catch (error) {
      this.logService.error("LastPass import failed:", errorName(error));
    } finally {
      this.lastPassUi.end(session);
    }
  }

  /** Keeps the card busy from Continue until the import ends, however it ends. */
  private async runOnePasswordLogin(): Promise<void> {
    const session = this.onePasswordUi.begin();
    try {
      await this.onContinue();
    } catch (error) {
      this.logService.error("1Password import failed:", errorName(error));
    } finally {
      this.onePasswordUi.end(session);
    }
  }

  // Enabled first: enabling a control re-runs its validators, which would wipe the error.
  private restoreOnePasswordStep(returned: OnePasswordStepReturn): void {
    const controls = this.formGroup.controls;
    this.directStep.set("credentials");
    setEnabled(controls.onePasswordEmail, true);
    setEnabled(controls.onePasswordSignInAddress, true);
    setEnabled(controls.onePasswordDomain, true);
    controls.onePasswordEmail.setValue(returned.account.email);
    controls.onePasswordSignInAddress.setValue(returned.account.subdomain);
    controls.onePasswordDomain.setValue(returned.account.domain);
  }
}
