import { LiveAnnouncer } from "@angular/cdk/a11y";
import { DOCUMENT } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from "@angular/forms";
import { Router } from "@angular/router";
import { catchError, map, of } from "rxjs";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { CipherType } from "@bitwarden/common/vault/enums";
import {
  AsyncActionsModule,
  BitwardenIcon,
  ButtonModule,
  CalloutModule,
  CardContentComponent,
  CheckboxModule,
  DialogService,
  FormFieldModule,
  IconTileComponent,
  LinkModule,
  RadioButtonModule,
  SegmentedCardComponent,
  SelectComponent,
  SelectModule,
  SpinnerComponent,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  ImportDestinationKind,
  ImportDestinationOption,
  ImportDestinationsState,
  ImportResult,
  ImportResultError,
  ImportResultErrorKey,
  SdkImportCredentials,
} from "../../models";
import { isEmptySdkSummary } from "../../sdk";
import {
  cloneImportResult,
  countAfterRemoval,
  countCipherTypes,
  ImportDestinationServiceAbstraction,
  ImportStagingServiceAbstraction,
  ImportUpgradeServiceAbstraction,
  ItemTypeCounts,
  StagedImport,
} from "../../services";
import { ImportErrorDialogComponent } from "../dialog";
import { errorName } from "../error-name";
import {
  ImportOutcomeContext,
  ImportOutcomePresenter,
} from "../import-confirmation/import-outcome-presenter";
import { OnePasswordInlineAuthUi } from "../import-controls/direct/onepassword/onepassword-inline-auth-ui";
import {
  OnePasswordDirectImportRunner,
  ReturnedToOnePasswordStep,
} from "../import-controls/direct/onepassword-direct-import-runner";
import { ImportOnePasswordPromptComponent } from "../import-controls/import-onepassword-prompt.component";
import { FinishedImportOutcome } from "../import-controls/import-outcome";
import { KdbxFailure, kdbxFailureFor } from "../import-controls/kdbx-failure";
import { presentImportOutcome } from "../import-controls/present-import-outcome";
import { ImportProgressComponent } from "../import-progress";
import { resolveImportReturnDestination } from "../import-return-destination";

/** Thrown once the import has been handed back to the step that chose the file: nothing to show. */
class ReturnedToFileStep extends Error {}

/** What an import runs on: parsed items to write, or an SDK import that parses as it writes. */
type PreparedImport =
  | { kind: "items"; items: ImportResult }
  | { kind: "sdk"; staged: Extract<StagedImport, { kind: "sdk" }> }
  | { kind: "onepassword"; staged: Extract<StagedImport, { kind: "onepassword" }> };

const RESTRICTED_TYPE_KEYS: Record<CipherType, string> = {
  [CipherType.Login]: "importRestrictedTypeLogin",
  [CipherType.SecureNote]: "importRestrictedTypeSecureNote",
  [CipherType.Card]: "importRestrictedTypeCard",
  [CipherType.Identity]: "importRestrictedTypeIdentity",
  [CipherType.SshKey]: "importRestrictedTypeSshKey",
  [CipherType.BankAccount]: "importRestrictedTypeBankAccount",
  [CipherType.DriversLicense]: "importRestrictedTypeDriversLicense",
  [CipherType.Passport]: "importRestrictedTypePassport",
};

const POLICY_HELP_URL = "https://bitwarden.com/help/policies/#manage-item-types";

/**
 * Lets the user choose where the staged items land (My vault, My items, or an organization,
 * optionally in one of its shared folders), then imports them. An organization requires
 * confirming that the data may be shared with its members.
 */
@Component({
  selector: "importer-destination",
  templateUrl: "./import-destination.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    ButtonModule,
    CalloutModule,
    CardContentComponent,
    CheckboxModule,
    FormFieldModule,
    I18nPipe,
    IconTileComponent,
    ImportOnePasswordPromptComponent,
    ImportProgressComponent,
    LinkModule,
    RadioButtonModule,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SelectModule,
    SpinnerComponent,
    TypographyModule,
  ],
  // Scoped to the component: the runner injects ImportUpgradeServiceAbstraction, which the host
  // components provide, and the prompt UI holds per-import state.
  providers: [OnePasswordDirectImportRunner, OnePasswordInlineAuthUi],
})
export class ImportDestinationComponent {
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly dialogService = inject(DialogService);
  private readonly toastService = inject(ToastService);
  private readonly syncService = inject(SyncService);
  private readonly presenter = inject(ImportOutcomePresenter);
  private readonly document = inject(DOCUMENT);
  private readonly liveAnnouncer = inject(LiveAnnouncer);
  private readonly destinationService = inject(ImportDestinationServiceAbstraction);
  private readonly stagingService = inject(ImportStagingServiceAbstraction);
  private readonly importService = inject(ImportUpgradeServiceAbstraction);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly onePasswordUi = inject(OnePasswordInlineAuthUi);

  /** Where an organization import was started from, so its result dialog can lead back there. */
  readonly returnTo = input<string | undefined>(undefined);

  /** The vault the import was started from. The location step starts on that organization, and on
   *  the collection if it is one the user can pick there. */
  readonly defaultOrganizationId = input<OrganizationId | undefined>(undefined);
  readonly defaultCollectionId = input<CollectionId | undefined>(undefined);

  // Read when the user presses Import: whoever is active when the import ends may be someone else.
  private readonly activeUserId = toSignal(
    inject(AccountService).activeAccount$.pipe(map((account) => account?.id)),
  );

  /** Fires once the import succeeds, not on button click. */
  readonly continue = output<void>();

  /** Fires when the user clicks Back, after the staged items are dropped. */
  readonly back = output<void>();

  protected readonly policyHelpUrl = POLICY_HELP_URL;

  private readonly state = toSignal(
    this.destinationService.destinations$.pipe(
      map((value): ImportDestinationsState => ({ status: "ready", value })),
      catchError((error: unknown) => {
        this.logService.error("Error loading import destinations:", errorName(error));
        return of<ImportDestinationsState>({ status: "error" });
      }),
    ),
    { initialValue: { status: "pending" } as ImportDestinationsState },
  );

  protected readonly pending = computed(() => this.state().status === "pending");
  protected readonly failed = computed(() => this.state().status === "error");

  private readonly options = computed<readonly ImportDestinationOption[]>(() => {
    const state = this.state();
    return state.status === "ready" ? state.value.options : [];
  });

  // Per-type item counts. Unavailable for an SDK import and for a file only the organization's
  // key can read.
  private readonly typeCounts = this.stagedTypeCounts();

  protected readonly destinationControl = new FormControl<string | null>(null);
  protected readonly moveToSharedFolderControl = new FormControl(false, { nonNullable: true });

  // Custom validator first so its message wins; Validators.required kept so the asterisk renders.
  private readonly sharedFolderRequiredValidator: ValidatorFn = (control: AbstractControl) =>
    control.value != null ? null : this.sharedFolderRequiredError();

  protected readonly sharedFolderControl = new FormControl<CollectionView | null>(null, [
    this.sharedFolderRequiredValidator,
    Validators.required,
  ]);

  private readonly moveToSharedFolderInput = viewChild("moveToSharedFolder", {
    read: ElementRef<HTMLInputElement>,
  });
  private readonly sharedFolderSelect = viewChild(SelectComponent);

  protected readonly formGroup = new FormGroup({
    destination: this.destinationControl,
    moveToSharedFolder: this.moveToSharedFolderControl,
    sharedFolder: this.sharedFolderControl,
  });

  private readonly selectedId = toSignal(this.destinationControl.valueChanges, {
    initialValue: this.destinationControl.value,
  });
  private readonly moveToSharedFolder = toSignal(this.moveToSharedFolderControl.valueChanges, {
    initialValue: this.moveToSharedFolderControl.value,
  });

  protected readonly selectedOption = computed(() =>
    this.options().find((option) => option.id === this.selectedId()),
  );

  // "Location" wording whenever a My items card is offered.
  private readonly usesLocationWording = computed(() =>
    this.options().some((option) => option.kind === ImportDestinationKind.MyItems),
  );

  protected readonly titleKey = computed(() =>
    this.usesLocationWording() ? "selectALocationTitle" : "selectAVaultTitle",
  );

  protected readonly cards = computed(() =>
    this.options().map((option) => ({
      id: option.id,
      icon: this.iconFor(option),
      label: this.labelFor(option),
      hint: this.hintFor(option),
    })),
  );

  protected readonly restrictionCallouts = computed(() =>
    (this.selectedOption()?.restrictions ?? []).map((restriction) => ({
      key: restriction.organizationName,
      text: this.i18nService.t(
        "importItemTypesRestricted",
        restriction.organizationName,
        new Intl.ListFormat(this.document.documentElement.lang || undefined, {
          style: "long",
          type: "conjunction",
        }).format(restriction.types.map((type) => this.i18nService.t(RESTRICTED_TYPE_KEYS[type]))),
      ),
    })),
  );

  // An org offers the choice when the user has a shared folder to pick, or always in the admin
  // console.
  protected readonly showMoveToSharedFolder = computed(() => {
    const option = this.selectedOption();
    return (
      option?.kind === ImportDestinationKind.Organization &&
      (option.sharedFolders.length > 0 || option.lockedToOrganization === true)
    );
  });

  // In the admin console there is one place the items can go, so the page says where.
  protected readonly description = computed(() => {
    const option = this.selectedOption();
    return option?.lockedToOrganization
      ? this.i18nService.t("importIntoOrganization", option.organizationName ?? "")
      : this.i18nService.t("importDestinationDescription");
  });

  protected readonly showSharedFolder = computed(
    () => this.showMoveToSharedFolder() && this.moveToSharedFolder(),
  );

  /** The refusal for an org the user has no shared folder in; unset until Import is refused. */
  protected readonly noSharedFolderError = signal<string | undefined>(undefined);

  protected readonly moveToSharedFolderLabel = computed(() => {
    // The admin console is already in the organization, so its label doesn't name it.
    if (this.selectedOption()?.lockedToOrganization) {
      return this.i18nService.t("importMoveAllItemsIntoSharedFolder");
    }
    const name = this.selectedOption()?.organizationName ?? "";
    return this.i18nService.t(
      /^[aeiou]/i.test(name.trim())
        ? "importMoveAllItemsIntoSharedFolderAn"
        : "importMoveAllItemsIntoSharedFolderA",
      name,
    );
  });

  protected readonly importLabel = computed(() => {
    if (this.onePasswordPrompt() != null) {
      return this.i18nService.t("continue");
    }
    if (this.typeCounts == null) {
      return this.i18nService.t("importVerb");
    }
    // Same rule as the import filter, so the count matches what is imported.
    const count = countAfterRemoval(this.typeCounts, this.selectedOption()?.removedTypes ?? []);
    return count === 1
      ? this.i18nService.t("importItemsSingular")
      : this.i18nService.t("importItemsCount", count.toString());
  });

  protected readonly importing = signal(false);

  // False once the import has run, when nothing is left to import.
  private readonly hasStagedItems = toSignal(
    this.stagingService.staged$.pipe(map((staged) => staged != null)),
    { initialValue: this.stagingService.current() != null },
  );

  protected readonly importDisabled = computed(
    () =>
      this.state().status !== "ready" ||
      this.options().length === 0 ||
      !this.hasStagedItems() ||
      this.onePasswordUi.waiting() ||
      this.importWaiting(),
  );

  /** An import is running or its result is being shown, and no prompt is waiting for an answer.
   *  A 1Password import doesn't hold the form, so without this a second press would start it again. */
  private readonly importWaiting = computed(
    () => this.importing() && this.onePasswordPrompt() == null,
  );

  /** The 1Password prompt waiting for the user, shown in place of the location form. */
  protected readonly onePasswordPrompt = computed(() => {
    const stage = this.onePasswordUi.stage();
    return stage.kind === "code" || stage.kind === "ssoLogin" || stage.kind === "ssoCode"
      ? stage
      : undefined;
  });

  /** A running 1Password import can't be cancelled until it asks for something. */
  protected readonly backDisabled = computed(
    () => this.onePasswordUi.importing() || this.importWaiting(),
  );

  constructor() {
    // Drop everything staged, however this screen is left.
    inject(DestroyRef).onDestroy(() => {
      this.onePasswordUi.leave();
      this.stagingService.clear();
    });

    // The vault the import was started from is selected once, when the cards are first known. Past
    // that, and without one, the first card is selected by default, and again if the list no longer
    // holds the selection.
    let defaultScopeApplied = false;
    effect(() => {
      const options = this.options();
      if (!defaultScopeApplied && options.length > 0) {
        defaultScopeApplied = true;
        if (this.applyDefaultScope(options)) {
          return;
        }
        this.destinationControl.setValue(options[0].id);
        this.applyDefaultFolder(options[0]);
        return;
      }
      if (!options.some((option) => option.id === this.destinationControl.value)) {
        this.destinationControl.setValue(options[0]?.id ?? null);
      }
    });

    // The shared folder is never remembered, not even when switching back to an earlier org.
    this.destinationControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.moveToSharedFolderControl.reset(false);
      this.sharedFolderControl.reset(null);
      this.noSharedFolderError.set(undefined);
    });

    effect(() => {
      const show = this.showSharedFolder();
      if (show && this.sharedFolderControl.disabled) {
        this.sharedFolderControl.enable();
      } else if (!show && this.sharedFolderControl.enabled) {
        this.sharedFolderControl.disable();
        this.sharedFolderControl.reset(null);
      }
    });

    effect(() => {
      if (this.failed()) {
        this.toastService.showToast({
          variant: "error",
          title: undefined,
          message: this.i18nService.t("errorOccurred"),
        });
      }
    });
  }

  // Selects what the vault the import was started from points at. Only ever picks among the cards
  // it was given, so the URL it came from can't choose a destination the user wasn't offered.
  // Returns whether it chose a card.
  private applyDefaultScope(options: readonly ImportDestinationOption[]): boolean {
    const organizationId = this.defaultOrganizationId();
    // The admin console has the one organization and, as in the legacy import, takes no default
    // from the URL.
    if (organizationId == null || options.some((option) => option.lockedToOrganization)) {
      return false;
    }
    const collectionId = this.defaultCollectionId();

    // The organization's My items card, when the scope is its My items collection or names no
    // collection at all: under the ownership policy My items is where the legacy import starts.
    const myItems = options.find(
      (option) =>
        option.kind === ImportDestinationKind.MyItems &&
        option.organizationId === organizationId &&
        (collectionId == null || option.defaultCollection?.id === collectionId),
    );
    if (myItems != null) {
      this.destinationControl.setValue(myItems.id);
      return true;
    }

    const organization = options.find(
      (option) =>
        option.kind === ImportDestinationKind.Organization &&
        option.organizationId === organizationId,
    );
    if (organization == null) {
      return false;
    }
    const folder =
      collectionId == null
        ? undefined
        : organization.sharedFolders.find((candidate) => candidate.id === collectionId);

    // A collection the user can't pick falls to My items under the ownership policy, as in legacy.
    const fallbackMyItems =
      folder == null
        ? options.find(
            (option) =>
              option.kind === ImportDestinationKind.MyItems &&
              option.organizationId === organizationId,
          )
        : undefined;
    if (fallbackMyItems != null) {
      this.destinationControl.setValue(fallbackMyItems.id);
      return true;
    }
    this.destinationControl.setValue(organization.id);

    // After the destination, which resets both of these when it changes.
    if (folder != null) {
      this.moveToSharedFolderControl.setValue(true);
      this.sharedFolderControl.setValue(folder);
    }
    return true;
  }

  // The shared folder an option starts with picked, such as the user's own My items collection in
  // the admin console under the ownership policy. Set after the destination, which resets it.
  private applyDefaultFolder(option: ImportDestinationOption): void {
    if (option.kind !== ImportDestinationKind.Organization || option.defaultSharedFolder == null) {
      return;
    }
    this.moveToSharedFolderControl.setValue(true);
    this.sharedFolderControl.setValue(option.defaultSharedFolder);
  }

  protected onBack(): void {
    this.onePasswordUi.leave();
    this.stagingService.clear();
    this.back.emit();
  }

  protected readonly submit = async (): Promise<void> => {
    // Import answers the prompt of a running 1Password import, and a second press can't start
    // another one.
    if (this.onePasswordUi.loginActive()) {
      this.onePasswordUi.answer();
      return;
    }

    const option = this.selectedOption();
    const staged = this.stagingService.current();
    if (option == null || staged == null || this.importDisabled()) {
      return;
    }

    if (this.showSharedFolder() && this.sharedFolderControl.invalid) {
      this.requireSharedFolder();
      return;
    }
    const sharedFolder = this.showSharedFolder() ? this.sharedFolderControl.value : null;
    const isOrganization = option.kind === ImportDestinationKind.Organization;

    let prepared: PreparedImport;
    try {
      prepared = await this.prepare(staged, option.organizationId);
    } catch (error) {
      this.reportFailure(error);
      return;
    }

    // Checked before the sharing dialog so the user isn't asked to confirm an import that will be
    // refused. An SDK import has no items to inspect and is always refused for an org without a
    // target. An admin console admin may import with no target.
    if (
      isOrganization &&
      !option.allowsUnassignedItems &&
      sharedFolder == null &&
      (prepared.kind === "sdk" ||
        prepared.kind === "onepassword" ||
        (await this.destinationService.hasUnassignedItems(prepared.items, option.organizationId)))
    ) {
      this.requireSharedFolder();
      return;
    }

    // Nothing is shared when the items go into the user's own My items collection, as in the legacy
    // import, which skipped the warning for a My items target.
    const intoOwnMyItems =
      sharedFolder != null &&
      (option.lockedToOrganization
        ? sharedFolder.id === option.defaultSharedFolder?.id
        : sharedFolder.isDefaultCollection);
    if (isOrganization && !intoOwnMyItems && !(await this.confirmSharing(option))) {
      return;
    }

    const target =
      option.kind === ImportDestinationKind.MyItems
        ? option.defaultCollection
        : (sharedFolder ?? undefined);

    // Before the import writes anything, so nothing here can fail once items are in the vault. Only
    // the admin console has a page to return to, as in the legacy import.
    const returnDestination = resolveImportReturnDestination(
      this.returnTo(),
      option.lockedToOrganization ? option.organizationId : undefined,
      this.router,
      this.i18nService,
    );

    const userId = this.activeUserId();
    if (userId == null) {
      return;
    }

    const finished = this.importAndContinue(
      prepared,
      staged,
      option.organizationId,
      target,
      option.allowsUnassignedItems ?? false,
      userId,
      returnDestination,
    );
    // A 1Password import asks for codes while it runs, so the form can't wait on it.
    if (prepared.kind === "onepassword") {
      void finished.catch((error) => this.logService.error("Import failed:", errorName(error)));
      return;
    }
    await finished;
  };

  private async importAndContinue(
    prepared: PreparedImport,
    staged: StagedImport,
    organizationId: OrganizationId | undefined,
    target: CollectionView | undefined,
    canAccessImportExport: boolean,
    userId: UserId,
    returnDestination: ImportOutcomeContext["returnDestination"],
  ): Promise<void> {
    this.importing.set(true);
    try {
      let outcome: FinishedImportOutcome | undefined;
      try {
        outcome = await this.runImport(prepared, organizationId, target, canAccessImportExport);
      } catch (error) {
        this.reportFailure(error);
        return;
      }
      // Nothing was imported and the reason is shown: the user stays here to try again.
      if (outcome == null) {
        return;
      }

      // Includes the post-import sync, so the progress stays up until the vault is current.
      await presentImportOutcome(
        outcome,
        {
          syncService: this.syncService,
          logService: this.logService,
          presenter: this.presenter,
        },
        {
          userId,
          file: staged.kind === "file" || staged.kind === "sdk" ? staged.importedFile : undefined,
          returnDestination,
        },
      );
    } finally {
      this.importing.set(false);
    }
    this.stagingService.clear();
    this.continue.emit();
  }

  private stagedTypeCounts(): ItemTypeCounts | undefined {
    const staged = this.stagingService.current();
    switch (staged?.kind) {
      case "file":
        return staged.itemTypeCounts;
      case "parsed":
        return countCipherTypes(staged.result.ciphers);
      default:
        return undefined;
    }
  }

  private confirmSharing(option: ImportDestinationOption): Promise<boolean> {
    return this.dialogService.openSimpleDialog({
      title: { key: "importToOrganization", placeholders: [option.organizationName ?? ""] },
      content: { key: "importDataMayBeShared" },
      type: "warning",
      acceptButtonText: { key: "continue" },
      cancelButtonText: { key: "cancel" },
    });
  }

  private sharedFolderRequiredError() {
    return { sharedFolderRequired: { message: this.i18nService.t("importSharedFolderRequired") } };
  }

  // Shows the inline error on the control the user can act on, and focuses it: the dropdown when
  // the box is checked, otherwise the checkbox, since the dropdown is hidden until it is checked.
  // An org with no shared folder to choose has neither, so the error goes in a callout.
  private requireSharedFolder(): void {
    if (!this.showMoveToSharedFolder()) {
      const message = this.i18nService.t(
        "importNoSharedFoldersForOrg",
        this.selectedOption()?.organizationName ?? "",
      );
      this.noSharedFolderError.set(message);
      void this.liveAnnouncer.announce(message, "assertive");
      return;
    }
    if (this.showSharedFolder()) {
      this.sharedFolderControl.markAsTouched();
      this.sharedFolderSelect()?.select().focus();
      return;
    }
    this.moveToSharedFolderControl.setErrors(this.sharedFolderRequiredError());
    this.moveToSharedFolderControl.markAsTouched();
    this.moveToSharedFolderInput()?.nativeElement.focus();
    // The checkbox's error text has no live region, so screen readers need it announced.
    void this.liveAnnouncer.announce(this.i18nService.t("importSharedFolderRequired"), "assertive");
  }

  private reportFailure(error: unknown): void {
    if (error instanceof ReturnedToFileStep || error instanceof ReturnedToOnePasswordStep) {
      return;
    }
    // Shown as toasts, as in credential parsing. A mismatch comes only from the encrypted Bitwarden
    // JSON importer.
    if (error instanceof ImportResultError) {
      let toastKey: string | undefined;
      switch (error.errorKey) {
        case ImportResultErrorKey.AccountMismatch:
          toastKey = "importEncryptionKeyMismatch";
          break;
        case ImportResultErrorKey.TooMuchData:
          toastKey = "importTooMuchData";
          break;
        case ImportResultErrorKey.NothingImported:
          toastKey = "importFileEmpty";
          break;
      }
      if (toastKey != null) {
        this.toastService.showToast({
          variant: "error",
          title: undefined,
          message: this.i18nService.t(toastKey),
        });
        return;
      }
    }
    this.logService.error("Import failed:", errorName(error));
    // The dialog reads .message; an unmapped SDK rejection may not be an Error.
    this.dialogService.open(ImportErrorDialogComponent, {
      data: error instanceof Error ? error : new Error(String(error)),
    });
  }

  // The items to import, parsed or reshaped for the destination org (importers shape their output
  // by it). Built fresh on each attempt: the import modifies its input, so a retry on the same
  // object would apply the target twice. An SDK import has no items: it parses as it writes.
  private async prepare(
    staged: StagedImport,
    organizationId: OrganizationId | undefined,
  ): Promise<PreparedImport> {
    switch (staged.kind) {
      case "file": {
        const importer = this.importService.getImporter(
          staged.format,
          () => Promise.resolve(staged.filePassword ?? ""),
          organizationId,
        );
        if (importer == null) {
          throw new Error(this.i18nService.t("selectFormat"));
        }
        return { kind: "items", items: await this.importService.parse(importer, staged.contents) };
      }
      case "parsed": {
        const copy = cloneImportResult(staged.result);
        if (organizationId != null) {
          this.importService.toOrganizationShape(copy, organizationId);
        }
        return { kind: "items", items: copy };
      }
      case "sdk":
        return { kind: "sdk", staged };
      case "onepassword":
        return { kind: "onepassword", staged };
    }
  }

  // `undefined`: nothing was imported and the reason is shown, so the user stays on this step.
  private async runImport(
    prepared: PreparedImport,
    organizationId: OrganizationId | undefined,
    target: CollectionView | undefined,
    canAccessImportExport: boolean,
  ): Promise<FinishedImportOutcome | undefined> {
    if (prepared.kind === "onepassword") {
      const session = this.onePasswordUi.begin();
      try {
        return await this.injector
          .get(OnePasswordDirectImportRunner)
          .runStaged(prepared.staged, organizationId, target, canAccessImportExport);
      } catch (error) {
        // The account was handed back to the step that collects it.
        if (error instanceof ReturnedToOnePasswordStep) {
          this.onBack();
        }
        throw error;
      } finally {
        this.onePasswordUi.end(session);
      }
    }

    if (prepared.kind === "items") {
      const result = await this.importService.importImportResult(
        prepared.items,
        organizationId,
        target,
        canAccessImportExport,
      );
      return { kind: "imported", result };
    }

    const { staged } = prepared;
    try {
      const sdkSummary = await this.importService.importWithSdk(
        staged.format,
        staged.file,
        staged.credentials,
        organizationId,
        target,
        canAccessImportExport,
      );
      if (isEmptySdkSummary(sdkSummary)) {
        throw new ImportResultError(
          this.i18nService.t("importFileEmpty"),
          ImportResultErrorKey.NothingImported,
        );
      }
      return { kind: "importedWithSdk", sdkSummary };
    } catch (error) {
      if (error instanceof ImportResultError) {
        throw error;
      }
      this.logService.error("SDK importer error:", errorName(error));
      const messageKey = this.importService.sdkErrorMessageKey(staged.format, error);
      // Only the kdbx importer maps to these keys; its file and password are only checked here.
      const failure = kdbxFailureFor(messageKey);
      if (failure != null && staged.credentials.kind === "passwordWithKeyFile") {
        this.returnToFileStep(staged, staged.credentials, failure);
        throw new ReturnedToFileStep();
      }
      throw messageKey != null ? new Error(this.i18nService.t(messageKey)) : error;
    }
  }

  // The user fixes it where the file was chosen. The bytes are copied first: leaving this step
  // zeroes the staged ones.
  private returnToFileStep(
    staged: Extract<StagedImport, { kind: "sdk" }>,
    credentials: Extract<SdkImportCredentials, { kind: "passwordWithKeyFile" }>,
    failure: KdbxFailure,
  ): void {
    this.stagingService.returnToFileStep({
      format: staged.format,
      file: { name: staged.importedFile?.name ?? "export.kdbx", bytes: staged.file.slice() },
      password: credentials.password,
      keyFile: credentials.keyFile
        ? { name: credentials.keyFileName ?? "key file", bytes: credentials.keyFile.slice() }
        : null,
      error: failure,
    });
    this.onBack();
  }

  // A default collection gets the user icon, as in the legacy import. In an admin console import
  // it is another member's My items collection.
  protected folderIcon(folder: CollectionView): BitwardenIcon {
    return folder.isDefaultCollection ? "bwi-user" : "bwi-shared-folder";
  }

  private iconFor(option: ImportDestinationOption): BitwardenIcon {
    if (option.kind !== ImportDestinationKind.Organization) {
      return "bwi-user";
    }
    return option.productTierType === ProductTierType.Free ||
      option.productTierType === ProductTierType.Families
      ? "bwi-family"
      : "bwi-business";
  }

  private labelFor(option: ImportDestinationOption): string {
    switch (option.kind) {
      case ImportDestinationKind.MyVault:
        return this.i18nService.t("myVault");
      case ImportDestinationKind.MyItems:
        return this.i18nService.t("importMyItemsOption");
      case ImportDestinationKind.Organization:
        return option.organizationName ?? "";
    }
  }

  private hintFor(option: ImportDestinationOption): string {
    switch (option.kind) {
      case ImportDestinationKind.MyVault:
        return this.i18nService.t("importVisibleOnlyToYou");
      case ImportDestinationKind.MyItems:
        return this.i18nService.t("importMyItemsOwnedBy", option.organizationName ?? "");
      case ImportDestinationKind.Organization:
        return this.i18nService.t(this.organizationHintKey(option));
    }
  }

  private organizationHintKey(option: ImportDestinationOption): string {
    switch (option.productTierType) {
      case ProductTierType.Free:
        return "importSharedWithOnePerson";
      case ProductTierType.Families:
        return "importFamilyVault";
      default:
        return "importOrganizationVault";
    }
  }
}
