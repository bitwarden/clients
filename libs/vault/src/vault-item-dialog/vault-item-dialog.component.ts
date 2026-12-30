// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule, NgComponentOutlet } from "@angular/common";
import {
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Inject,
  OnDestroy,
  OnInit,
  Type,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import {
  BehaviorSubject,
  concatMap,
  distinctUntilChanged,
  EMPTY,
  firstValueFrom,
  Observable,
  Subject,
  switchMap,
} from "rxjs";
import { map } from "rxjs/operators";

import { PremiumBadgeComponent } from "@bitwarden/angular/billing/components/premium-badge";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { EventCollectionService, EventType } from "@bitwarden/common/dirt/event-logs";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { CipherId, CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { ViewPasswordHistoryService } from "@bitwarden/common/vault/abstractions/view-password-history.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { UnionOfValues } from "@bitwarden/common/vault/types/union-of-values";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import {
  RestrictedCipherAction,
  RestrictedCipherPolicy,
} from "@bitwarden/common/vault/utils/restricted-cipher-policy";
import {
  AsyncActionsModule,
  BitIconButtonComponent,
  ChipActionComponent,
  ButtonModule,
  CenterPositionStrategy,
  DIALOG_DATA,
  DialogComponent,
  DialogModule,
  DialogRef,
  DialogService,
  IconButtonModule,
  IconModule,
  ItemModule,
  ToastService,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { CipherFormComponent, CipherFormConfig, CipherFormModule } from "../cipher-form";
import {
  AttachmentDialogCloseResult,
  AttachmentDialogResult,
  AttachmentsDialogParams,
  AttachmentsV2Component,
} from "../cipher-view/attachments/attachments-v2.component";
import { CipherViewComponent } from "../cipher-view/cipher-view.component";
import { DecryptionFailureDialogComponent } from "../components/decryption-failure-dialog/decryption-failure-dialog.component";
import { ATTACHMENTS_NUDGE_OPTIONS } from "../premium-upgrade-nudge-options";
import { VaultViewPasswordHistoryService } from "../services/view-password-history.service";
import { SHARE_ITEM_ENTRY_POINT } from "../tokens/share-item-entry-point.token";
import { deleteFailureMessageKey } from "../utils/delete-failure-message";

export type VaultItemDialogMode = "view" | "form";

export interface VaultItemDialogParams {
  /**
   * The mode of the dialog.
   * - `view` is for viewing an existing cipher.
   * - `form` is for editing or creating a new cipher.
   */
  mode: VaultItemDialogMode;

  /**
   * The configuration object for the dialog and form.
   */
  formConfig: CipherFormConfig;

  /**
   * The ID of the active collection. This is know the collection filter selected by the user.
   */
  activeCollectionId?: CollectionId;

  /**
   * If true, the dialog is being opened from the admin console.
   */
  isAdminConsoleAction?: boolean;

  /**
   * Function to restore a cipher from the trash.
   */
  restore?: (c: CipherViewLike) => Promise<void>;

  /**
   * Called each time a cipher is saved while the dialog stays open, e.g. after adding a new item.
   */
  cipherSaved?: (cipher: CipherView) => void;

  /**
   * Hides the footer's Delete button, for a caller that only offers editing.
   */
  hideDelete?: boolean;
}

export const VaultItemDialogResult = {
  /**
   * A cipher was saved (created or updated).
   */
  Saved: "saved",

  /**
   * A cipher was deleted from this dialog, permanently deleted elsewhere, or the user lost access to it.
   */
  Deleted: "deleted",

  /**
   * The dialog was closed to navigate the user the premium upgrade page.
   */
  PremiumUpgrade: "premiumUpgrade",

  /**
   * A cipher was restored
   */
  Restored: "restored",
} as const;

export type VaultItemDialogResult = UnionOfValues<typeof VaultItemDialogResult>;

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-vault-item-dialog",
  templateUrl: "vault-item-dialog.component.html",
  imports: [
    BitIconButtonComponent,
    ButtonModule,
    IconButtonModule,
    IconModule,
    CipherViewComponent,
    DialogModule,
    CommonModule,
    CipherFormModule,
    AsyncActionsModule,
    ChipActionComponent,
    ItemModule,
    PremiumBadgeComponent,
    I18nPipe,
    NgComponentOutlet,
  ],
  providers: [{ provide: ViewPasswordHistoryService, useClass: VaultViewPasswordHistoryService }],
})
export class VaultItemDialogComponent implements OnInit, OnDestroy {
  /**
   * Reference to the dialog content element. Used to scroll to the top of the dialog when switching modes.
   * @protected
   */
  protected readonly dialogContent = viewChild.required<ElementRef<HTMLElement>>("dialogContent");

  private readonly cipherFormComponent = viewChild.required(CipherFormComponent);

  private readonly dialogComponent = viewChild(DialogComponent);

  /**
   * Tracks if the cipher was ever modified while the dialog was open. Used to ensure the dialog emits the correct result
   * in case of closing with the X button or ESC key.
   * @private
   */
  private _cipherModified: boolean = false;

  /**
   * The original mode of the form when the dialog is first opened.
   * Used to determine if the form should switch to edit mode after successfully creating a new cipher.
   * @private
   */
  private _originalFormMode = this.params.formConfig.mode;

  /**
   * Subject to emit when the form is ready to be displayed.
   * @private
   */
  private _formReadySubject = new Subject<void>();

  /**
   * Tracks if the dialog is performing the initial load. Used to display a spinner while loading.
   * @private
   */
  protected performingInitialLoad: boolean = true;

  /**
   * The title of the dialog. Updates based on the dialog mode and cipher type.
   * @protected
   */
  protected title: string;

  /**
   * The current cipher being viewed. Undefined if creating a new cipher.
   * @protected
   */
  protected cipher?: CipherView;

  /**
   * The organization the current cipher belongs to. Undefined if creating a new cipher.
   * @protected
   */
  protected organization?: Organization;

  /**
   * The collections the current cipher is assigned to. Undefined if creating a new cipher.
   * @protected
   */
  protected collections?: CollectionView[];

  /**
   * Flag to indicate if the user has a premium subscription. Using for access to attachments, and archives
   * @protected
   */
  protected userHasPremium$ = this.accountService.activeAccount$.pipe(
    switchMap((account) =>
      this.billingAccountProfileStateService.hasPremiumFromAnySource$(account.id),
    ),
  );

  protected userId$ = this.accountService.activeAccount$.pipe(getUserId);

  /**
   * Flag to indicate if the user can archive items.
   * @protected
   */
  protected userCanArchive$ = this.userId$.pipe(
    switchMap((userId) => this.archiveService.userCanArchive$(userId)),
  );

  private readonly userCanArchive = toSignal(this.userCanArchive$, { initialValue: false });

  private readonly pm32009NewItemTypes = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PM32009NewItemTypes),
    { initialValue: false },
  );

  protected get isTrashFilter() {
    return !!this.cipher?.isDeleted;
  }

  protected get showCancel() {
    return !this.isTrashFilter && !this.showCipherView;
  }

  protected get showClose() {
    return this.isTrashFilter && !this.showRestore;
  }

  /**
   * The footer's trailing Archive/Unarchive/Delete icon buttons. Archive is a user field, so it
   * shows for a restricted cipher too; Delete is gated separately by {@link showDeleteButton}.
   */
  protected get showActionButtons() {
    return this.cipher !== null && this.formConfig.mode !== "clone";
  }

  /**
   * The footer's Delete icon button, withheld for a restricted cipher until it is revealed, and when
   * the caller hides it.
   */
  protected get showDeleteButton() {
    return (
      !this.params.hideDelete &&
      this.cipher != null &&
      RestrictedCipherPolicy.allows(this.cipher, RestrictedCipherAction.Delete, this.revealedView)
    );
  }

  /**
   * Determines if the user may restore the item.
   * A user may restore items if they have delete permissions and the item is in the trash.
   */
  protected async canUserRestore() {
    return this.isTrashFilter && this.cipher?.permissions.restore;
  }

  protected showRestore: boolean;

  protected get loadingForm() {
    return this.loadForm && !this.formReady;
  }

  protected get disableEdit() {
    return !this.canEdit && this.formConfig.mode !== "partial-edit";
  }

  /**
   * True for a restricted cipher, whose sensitive fields the server suppressed, until its full view
   * is revealed. Must not be edited, or saving would overwrite those fields with blanks.
   */
  protected get editBlockedByRestriction() {
    return (
      this.cipher != null &&
      !RestrictedCipherPolicy.allows(this.cipher, RestrictedCipherAction.Edit, this.revealedView)
    );
  }

  protected get showEdit() {
    // The host banner owns a restricted cipher's access flow until the full cipher is revealed.
    return (
      this.showCipherView &&
      !this.isTrashFilter &&
      !this.showRestore &&
      !this.editBlockedByRestriction
    );
  }

  protected get showCipherView() {
    return this.cipher != undefined && (this.params.mode === "view" || this.loadingForm);
  }

  protected get submitButtonText$(): Observable<string> {
    return this.userHasPremium$.pipe(
      map((hasPremium) =>
        this.isCipherArchived && !hasPremium
          ? this.i18nService.t("unArchiveAndSave")
          : this.i18nService.t("save"),
      ),
    );
  }

  protected get isCipherArchived() {
    return this.cipher?.isArchived;
  }

  protected get showArchiveOptions(): boolean {
    return !this.params.isAdminConsoleAction && this.params.mode === "view";
  }

  protected get showArchiveBtn(): boolean {
    return this.userCanArchive() && this.cipher?.canBeArchived;
  }

  protected get showUnarchiveBtn(): boolean {
    return this.isCipherArchived && !this.cipher?.isDeleted;
  }

  /**
   * Flag to initialize/attach the form component.
   */
  protected loadForm = this.params.mode === "form";

  /**
   * Flag to indicate the form is ready to be displayed.
   */
  protected formReady = false;

  protected formConfig: CipherFormConfig = this.params.formConfig;

  protected canDelete = false;

  protected canEdit = false;

  protected attachmentsButtonDisabled = false;

  protected confirmedPremiumUpgrade = false;

  /** The stored view of a restricted cipher. Shown whenever no revealed view exists. */
  private storedView?: CipherView;

  /** True while {@link cipher} is the revealed view from {@link RevealedCipherService}. */
  private revealed = false;

  /** {@link cipher} while it is the revealed view, for the restricted-data rule. */
  private get revealedView(): CipherView | undefined {
    return this.revealed ? this.cipher : undefined;
  }

  /**
   * The id of the cipher kept in sync with local state. Unset until {@link followLocalState} accepts
   * one.
   */
  private readonly syncedCipherId$ = new BehaviorSubject<CipherId | undefined>(undefined);

  /** True while this dialog deletes the cipher, which closes the dialog itself. */
  private deleting = false;

  /** Settles once every view `displayView$` has delivered so far is applied. */
  private displayViewApplied: Promise<void> = Promise.resolve();

  private readonly destroyRef = inject(DestroyRef);

  /**
   * The client's share entry point, if it has one. See {@link SHARE_ITEM_ENTRY_POINT}.
   *
   * The explicit type argument keeps `SafeInjectionToken`'s tagged generic from collapsing to `{}`
   * when this file is compiled as part of a consuming project, which the template type-checker
   * then rejects as an `ngComponentOutlet` value.
   */
  protected readonly shareItemEntryPoint = inject<Type<unknown>>(SHARE_ITEM_ENTRY_POINT, {
    optional: true,
  });

  constructor(
    @Inject(DIALOG_DATA) protected params: VaultItemDialogParams,
    private dialogRef: DialogRef<VaultItemDialogResult>,
    private dialogService: DialogService,
    private i18nService: I18nService,
    private toastService: ToastService,
    private messagingService: MessagingService,
    private logService: LogService,
    private cipherService: CipherService,
    private accountService: AccountService,
    private router: Router,
    private billingAccountProfileStateService: BillingAccountProfileStateService,
    private premiumUpgradeService: PremiumUpgradePromptService,
    private cipherAuthorizationService: CipherAuthorizationService,
    private apiService: ApiService,
    private eventCollectionService: EventCollectionService,
    private archiveService: CipherArchiveService,
    private configService: ConfigService,
    private revealedCipherService: RevealedCipherService,
    private premiumUpgradeNudgeService: PremiumUpgradeNudgeService,
  ) {
    this.updateTitle();
    this.premiumUpgradeService.upgradeConfirmed$
      .pipe(
        map((c) => c && (this.confirmedPremiumUpgrade = true)),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.syncedCipherId$
      .pipe(
        distinctUntilChanged(),
        switchMap((cipherId) =>
          cipherId == null
            ? EMPTY
            : this.userId$.pipe(
                switchMap((userId) =>
                  this.cipherService
                    .cipherView$(userId, cipherId)
                    .pipe(map((view) => ({ userId, cipherId, view }))),
                ),
              ),
        ),
        concatMap(({ userId, cipherId, view }) =>
          this.applySyncedView(userId, cipherId, view).catch((e: unknown) =>
            this.logService.error(e),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  async ngOnInit() {
    this.cipher = await this.getDecryptedCipherView(this.formConfig);
    if (this.cipher) {
      if (this.cipher.decryptionFailure) {
        this.dialogService.open(DecryptionFailureDialogComponent, {
          data: { cipherIds: [this.cipher.id] },
          positionStrategy: new CenterPositionStrategy(),
        });
        await this.dialogRef.close();
        return;
      }

      this.collections = this.formConfig.collections.filter((c) =>
        this.cipher.collectionIds?.includes(c.id),
      );
      this.organization = this.formConfig.organizations.find(
        (o) => o.id === this.cipher.organizationId,
      );

      if (RestrictedCipherPolicy.isRestricted(this.cipher)) {
        await this.followRevealedView(this.cipher);
      }

      this.canDelete = await firstValueFrom(
        this.cipherAuthorizationService.canDeleteCipher$(
          this.cipher,
          this.params.isAdminConsoleAction,
        ),
      );

      this.canEdit = await firstValueFrom(
        this.cipherAuthorizationService.canEditCipher$(
          this.cipher,
          this.params.isAdminConsoleAction,
        ),
      );

      if ((this.disableEdit || this.editBlockedByRestriction) && this.params.mode === "form") {
        this.params.mode = "view";
        this.loadForm = false;
        this.updateTitle();
      }

      await this.eventCollectionService.collect(
        EventType.Cipher_ClientViewed,
        this.cipher.id,
        false,
        this.cipher.organizationId,
      );

      await this.followLocalState(this.cipher);
    }

    this.showRestore = await this.canUserRestore();
    this.performingInitialLoad = false;
  }

  ngOnDestroy() {
    // If the user already confirmed a premium upgrade, don't emit any other result as it will overwrite the premium upgrade result.
    if (this.confirmedPremiumUpgrade) {
      return;
    }
    // If the cipher was modified, be sure we emit the saved result in case the dialog was closed with the X button or ESC key.
    if (this._cipherModified) {
      void this.dialogRef.close(VaultItemDialogResult.Saved);
    }
  }

  formStatusChanged(status: "disabled" | "enabled") {
    this.attachmentsButtonDisabled = status === "disabled";
  }

  /**
   * Called by the CipherFormComponent when the cipher is saved successfully.
   * @param cipherView - The newly saved cipher.
   */
  protected async onCipherSaved(cipherView: CipherView) {
    const activeUserId = await firstValueFrom(this.userId$);
    let cipher = await this.cipherService.get(cipherView.id, activeUserId);
    // A personal cipher (e.g. cloned to My vault) isn't reachable through the admin endpoints.
    if (cipherView.organizationId == null) {
      this.formConfig.admin = false;
    }
    const adminReload =
      this.formConfig.isAdminConsole &&
      cipherView.organizationId != null &&
      (cipher == null || this.formConfig.admin);

    // We successfully saved the cipher, update the dialog state and switch to view mode.
    // A restricted cipher's save result is restricted too; its view arrives through displayView$.
    if (this.storedView == null || adminReload) {
      this.cipher = cipherView;
    }
    this.collections = this.formConfig.collections.filter((c) =>
      cipherView.collectionIds?.includes(c.id),
    );

    // If the cipher was newly created (via add/clone), switch the form to edit for subsequent edits.
    if (this._originalFormMode === "add" || this._originalFormMode === "clone") {
      this.formConfig.mode = "edit";
      this.formConfig.initialValues = null;
    }

    // When the form config is used within the Admin Console, retrieve the cipher from the admin endpoint (if not found in local state)
    if (adminReload) {
      const cipherResponse = await this.apiService.getCipherAdmin(cipherView.id);
      cipherResponse.edit = true;
      cipherResponse.viewPassword = true;

      const cipherData = new CipherData(cipherResponse);
      cipher = new Cipher(cipherData);

      // Update organizationUseTotp from server response
      this.cipher.organizationUseTotp = cipher.organizationUseTotp;
    } else if (this.storedView != null) {
      // Re-read the saved restricted copy first, so a fall back shows the saved name and URIs.
      if (cipher != null) {
        this.storedView =
          (await this.cipherService.decrypt(cipher, activeUserId)) ?? this.storedView;
      }
      // Reveal the saved cipher again, and wait for displayView$ to show it or the fall back.
      await this.revealedCipherService.refresh(activeUserId, this.storedView.id as CipherId);
      await this.displayViewApplied;

      if (!this.revealed) {
        // The reveal ended or the read failed. Stay on the restricted copy, as reopening would,
        // rather than leave blanks an Edit could write over the suppressed fields.
        this._cipherModified = true;
        if (cipher != null) {
          this.formConfig.originalCipher = cipher;
        }
        this.showStoredView();
        await this.changeMode("view");
        return;
      }
    }

    // Store the updated cipher so any following edits use the most up to date cipher
    this.formConfig.originalCipher = cipher;
    this._cipherModified = true;
    this.params.cipherSaved?.(cipherView);
    await this.followLocalState(this.cipher);

    // Update canEdit based on the saved cipher (important for newly created items where canEdit was never set)
    this.canEdit = await firstValueFrom(
      this.cipherAuthorizationService.canEditCipher$(this.cipher, this.params.isAdminConsoleAction),
    );

    this.canDelete = await firstValueFrom(
      this.cipherAuthorizationService.canDeleteCipher$(
        this.cipher,
        this.params.isAdminConsoleAction,
      ),
    );

    await this.changeMode("view");
  }

  /**
   * Called by the CipherFormComponent when the form is ready to be displayed.
   */
  protected onFormReady() {
    this.formReady = true;
    this._formReadySubject.next();
  }

  restore = async () => {
    await this.params.restore?.(this.cipher);
    await this.dialogRef.close(VaultItemDialogResult.Restored);
  };

  delete = async () => {
    if (!this.cipher) {
      return;
    }
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "deleteItem" },
      content: {
        key: this.cipher.isDeleted ? "permanentlyDeleteItemConfirmation" : "deleteItemConfirmation",
      },
      type: "warning",
    });

    if (!confirmed) {
      return;
    }

    this.deleting = true;
    try {
      await this.deleteCipher();
    } catch (e) {
      this.deleting = false;
      // Reporting Deleted would close the dialog on a delete the server refused.
      this.logService.error(e);
      this.toastService.showToast({
        variant: "error",
        message: this.i18nService.t(deleteFailureMessageKey(this.cipher)),
      });
      return;
    }

    this.toastService.showToast({
      variant: "success",
      title: this.i18nService.t("success"),
      message: this.i18nService.t(this.cipher.isDeleted ? "permanentlyDeletedItem" : "deletedItem"),
    });
    this.messagingService.send(
      this.cipher.isDeleted ? "permanentlyDeletedCipher" : "deletedCipher",
    );
    this._cipherModified = false;
    await this.dialogRef.close(VaultItemDialogResult.Deleted);
  };

  openAttachmentsDialog = async () => {
    const canAccessAttachments = await firstValueFrom(this.userHasPremium$);

    if (!canAccessAttachments) {
      if (
        !(await this.configService.getFeatureFlag(FeatureFlag.PM42214_FeatureBasedUpgradePaths))
      ) {
        await this.premiumUpgradeService.promptForPremium(this.cipher?.organizationId);
        return;
      }

      if (this.cipher?.organizationId != null) {
        await this.premiumUpgradeService.promptForPremium(this.cipher.organizationId);
        return;
      }

      if (
        !(await this.premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge(
          ATTACHMENTS_NUDGE_OPTIONS,
        ))
      ) {
        return;
      }
    }

    const dialogRef = this.dialogService.open<AttachmentDialogCloseResult, AttachmentsDialogParams>(
      AttachmentsV2Component,
      {
        data: {
          cipherId: this.formConfig.originalCipher?.id as CipherId,
          organizationId: this.formConfig.originalCipher?.organizationId as OrganizationId,
          canEditCipher: this.formConfig.originalCipher?.edit,
          admin: this.formConfig.admin,
        },
      },
    );

    const result = await firstValueFrom(dialogRef.closed);

    if (
      result.action === AttachmentDialogResult.Removed ||
      result.action === AttachmentDialogResult.Uploaded
    ) {
      const activeUserId = await firstValueFrom(this.userId$);

      let updatedCipherView: CipherView | undefined;

      if (this.formConfig.admin) {
        const cipherResponse = await this.apiService.getCipherAdmin(
          this.formConfig.originalCipher?.id,
        );
        const cipherData = new CipherData(cipherResponse);
        const cipher = new Cipher(cipherData);

        updatedCipherView = await this.cipherService.decrypt(cipher, activeUserId);
      } else if (this.storedView != null) {
        const cipherId = this.storedView.id as CipherId;
        await this.revealedCipherService.refresh(activeUserId, cipherId);
        updatedCipherView = this.revealedCipherService.get(activeUserId, cipherId);
      } else {
        updatedCipherView = await firstValueFrom(
          this.cipherService.cipherView$(
            activeUserId,
            this.formConfig.originalCipher?.id as CipherId,
          ),
        );
      }

      // Missing when, for example, a restricted cipher's reveal ended before the re-read.
      if (updatedCipherView == null) {
        this.logService.error(
          new Error(
            `Could not reload cipher ${this.formConfig.originalCipher?.id} after an attachment change.`,
          ),
        );
      } else {
        const reloadedCipherView = updatedCipherView;
        this.cipherFormComponent().patchCipher((currentCipher) => {
          currentCipher.attachments = reloadedCipherView.attachments;
          currentCipher.revisionDate = reloadedCipherView.revisionDate;

          return currentCipher;
        });
      }

      this._cipherModified = true;
    }
  };

  switchToEdit = async () => {
    if (!this.cipher) {
      return;
    }
    await this.changeMode("form");
  };

  cancel = async () => {
    // We're in View mode, we don't have a cipher, or we were cloning, close the dialog.
    if (this.params.mode === "view" || this.cipher == null || this.formConfig.mode === "clone") {
      await this.dialogRef.close(this._cipherModified ? VaultItemDialogResult.Saved : undefined);
      return;
    }

    // Refresh from local state so attachments modified during edit aren't stale in view mode.
    // A restricted cipher already shows the current view from displayView$.
    // Reads the stored cipher rather than `cipherView$`: a failed save clears the decrypted cache,
    // which then stays empty until local state changes, so waiting on it would hang.
    if (this.storedView == null) {
      const activeUserId = await firstValueFrom(this.userId$);
      const storedCipher = await this.cipherService.get(this.cipher.id, activeUserId);
      const latestCipher =
        storedCipher == null
          ? undefined
          : await this.cipherService.decrypt(storedCipher, activeUserId);
      if (latestCipher != null && !latestCipher.decryptionFailure) {
        this.cipher = latestCipher;
        // An admin's original cipher comes from the admin API, which grants permissions the
        // member's local copy may lack.
        if (!this.formConfig.admin) {
          this.formConfig.originalCipher = storedCipher;
        }
      }
    }

    // We're in Form mode, and we have a cipher, switch back to View mode.
    await this.changeMode("view");
  };

  updateCipherFromResponse = async (cipherResponse: CipherData, userId: UserId) => {
    const cipher: Cipher = new Cipher(cipherResponse);

    cipher.collectionIds = [...this.cipher.collectionIds];

    const cipherView = await this.cipherService.decrypt(cipher, userId);

    await this.onCipherSaved(cipherView);
  };

  archive = async () => {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "archiveItem" },
      content: { key: "archiveItemDialogContent" },
      acceptButtonText: { key: "archiveVerb" },
      type: "info",
    });

    if (!confirmed) {
      return;
    }

    const activeUserId = await firstValueFrom(this.userId$);
    try {
      const cipherResponse = await this.archiveService.archiveWithServer(
        this.cipher.id as CipherId,
        activeUserId,
      );

      await this.updateCipherFromResponse(cipherResponse, activeUserId);

      this.toastService.showToast({
        variant: "success",
        message: this.i18nService.t("itemArchiveToast"),
      });
    } catch {
      this.toastService.showToast({
        variant: "error",
        message: this.i18nService.t("errorOccurred"),
      });
    }
  };

  unarchive = async () => {
    const activeUserId = await firstValueFrom(this.userId$);
    try {
      const cipherResponse = await this.archiveService.unarchiveWithServer(
        this.cipher.id as CipherId,
        activeUserId,
      );

      await this.updateCipherFromResponse(cipherResponse, activeUserId);

      this.toastService.showToast({
        variant: "success",
        message: this.i18nService.t("itemUnarchivedToast"),
      });
    } catch {
      this.toastService.showToast({
        variant: "error",
        message: this.i18nService.t("errorOccurred"),
      });
    }
  };

  /**
   * Shows the revealed view of the restricted `storedView` while one exists, and the stored view
   * otherwise. Edit and deep links reveal first, so the permission checks see the revealed view.
   * `formConfig.originalCipher` stays the stored restricted cipher.
   */
  private async followRevealedView(storedView: CipherView): Promise<void> {
    this.storedView = storedView;
    const activeUserId = await firstValueFrom(this.userId$);
    // PoC: reveal before subscribing, so the first view is the revealed one when the user may see
    // it. `displayView$` alone first emits the stored view and reveals later.
    await this.revealedCipherService.getOrReveal(activeUserId, storedView.id as CipherId);

    this.revealedCipherService
      .displayView$(activeUserId, storedView)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((view) => {
        // Chained, so a fall back never lands before an in-flight reveal's permission reads.
        this.displayViewApplied = this.displayViewApplied
          .then(() => this.applyDisplayView(view))
          .catch((e: unknown) => this.logService.error(e));
      });
    // The first view arrives on subscribe. Wait for it, so the permission checks see it.
    await this.displayViewApplied;
  }

  private async applyDisplayView(view: CipherView): Promise<void> {
    // The holder only stores full views, so a restricted view is the stored fall back.
    if (RestrictedCipherPolicy.isRestricted(view)) {
      if (this.revealed) {
        this.showStoredView();
      }
      return;
    }
    if (view === this.cipher) {
      return;
    }
    this.cipher = view;
    this.revealed = true;
    this.canEdit = await firstValueFrom(
      this.cipherAuthorizationService.canEditCipher$(view, this.params.isAdminConsoleAction),
    );
    this.canDelete = await firstValueFrom(
      this.cipherAuthorizationService.canDeleteCipher$(view, this.params.isAdminConsoleAction),
    );
    this.updateTitle();
  }

  /** Falls back to the stored restricted view, leaving form mode since the form holds the full view. */
  private showStoredView(): void {
    this.cipher = this.storedView;
    this.revealed = false;
    this.loadForm = false;
    this.params.mode = "view";
    this.canEdit = false;
    this.canDelete = false;
    this.updateTitle();
  }

  /**
   * Keeps `cipher` in sync with local state, so changes from a background sync show without
   * reopening the dialog. Restricted ciphers follow `displayView$` instead, and admin ciphers come
   * from the admin API.
   */
  private async followLocalState(cipher: CipherView): Promise<void> {
    if (this.formConfig.admin || this.storedView != null) {
      return;
    }
    // The admin console loads a cipher missing from local state (e.g. unassigned) from the admin
    // API. Following it would read its absence as a delete and close the dialog.
    if (this.formConfig.isAdminConsole) {
      const userId = await firstValueFrom(this.userId$);
      if ((await this.cipherService.get(cipher.id, userId)) == null) {
        return;
      }
    }
    this.syncedCipherId$.next(cipher.id as CipherId);
  }

  /**
   * Applies a view of the followed cipher from local state. Closes the dialog when the cipher is gone,
   * and leaves an open form alone so a sync never discards the user's edits.
   */
  private async applySyncedView(
    userId: UserId,
    cipherId: CipherId,
    view: CipherView | undefined,
  ): Promise<void> {
    if (view == null) {
      // A cipher that became restricted leaves the decrypted views but stays in local state.
      if (this.deleting || (await this.cipherService.get(cipherId, userId)) != null) {
        return;
      }
      // Permanently deleted elsewhere, or the user lost access to it.
      this._cipherModified = false;
      await this.dialogRef.close(VaultItemDialogResult.Deleted);
      return;
    }

    if (this.editing || view.decryptionFailure || !this.changedSinceShown(view)) {
      return;
    }

    const cipher = await this.cipherService.get(cipherId, userId);
    const canEdit = await firstValueFrom(
      this.cipherAuthorizationService.canEditCipher$(view, this.params.isAdminConsoleAction),
    );
    const canDelete = await firstValueFrom(
      this.cipherAuthorizationService.canDeleteCipher$(view, this.params.isAdminConsoleAction),
    );
    // The user may have opened the form while the reads were in flight.
    if (this.editing) {
      return;
    }

    this.cipher = view;
    if (cipher != null) {
      this.formConfig.originalCipher = cipher;
    }
    this.collections = this.formConfig.collections.filter((c) =>
      view.collectionIds?.includes(c.id),
    );
    this.organization = this.formConfig.organizations.find((o) => o.id === view.organizationId);
    this.canEdit = canEdit;
    this.canDelete = canDelete;
    this.showRestore = await this.canUserRestore();
    this.updateTitle();
  }

  /** True while the form is open or loading, which holds edits a refresh would discard. */
  private get editing(): boolean {
    return this.params.mode !== "view" || this.loadForm;
  }

  /**
   * True when `view` differs from the shown cipher. A permission change from a collection access
   * update leaves the revision date alone, so the permissions are compared too.
   */
  private changedSinceShown(view: CipherView): boolean {
    if (this.cipher == null) {
      return false;
    }
    return (
      view.revisionDate?.getTime() > this.cipher.revisionDate?.getTime() ||
      view.edit !== this.cipher.edit ||
      view.viewPassword !== this.cipher.viewPassword ||
      view.permissions?.delete !== this.cipher.permissions?.delete ||
      view.permissions?.restore !== this.cipher.permissions?.restore
    );
  }

  private async getDecryptedCipherView(config: CipherFormConfig) {
    if (config.originalCipher == null) {
      return;
    }
    const activeUserId = await firstValueFrom(this.userId$);
    return await this.cipherService.decrypt(config.originalCipher, activeUserId);
  }

  private updateTitle(): void {
    const translation: { [key: string]: { [key: number]: string } } = {
      view: {
        [CipherType.Login]: "viewItemHeaderLoginSentenceCase",
        [CipherType.Card]: "viewItemHeaderCardSentenceCase",
        [CipherType.Identity]: "viewItemHeaderIdentitySentenceCase",
        [CipherType.SecureNote]: this.pm32009NewItemTypes()
          ? "viewItemHeaderSecureNote"
          : "viewItemHeaderNoteSentenceCase",
        [CipherType.SshKey]: "viewItemHeaderSshKey",
        [CipherType.BankAccount]: "viewItemHeaderBankAccount",
        [CipherType.DriversLicense]: "viewItemHeaderLicense",
        [CipherType.Passport]: "viewItemHeaderPassport",
      },
      new: {
        [CipherType.Login]: "addItemHeaderLogin",
        [CipherType.Card]: "addItemHeaderCard",
        [CipherType.Identity]: "addItemHeaderIdentity",
        [CipherType.SecureNote]: this.pm32009NewItemTypes()
          ? "addItemHeaderSecureNote"
          : "addItemHeaderNote",
        [CipherType.SshKey]: "addItemHeaderSshKey",
        [CipherType.BankAccount]: "addItemHeaderBankAccount",
        [CipherType.DriversLicense]: "addItemHeaderDriversLicense",
        [CipherType.Passport]: "addItemHeaderPassport",
      },
      edit: {
        [CipherType.Login]: "editItemHeaderLoginSentenceCase",
        [CipherType.Card]: "editItemHeaderCardSentenceCase",
        [CipherType.Identity]: "editItemHeaderIdentitySentenceCase",
        [CipherType.SecureNote]: this.pm32009NewItemTypes()
          ? "editItemHeaderSecureNote"
          : "editItemHeaderNoteSentenceCase",
        [CipherType.SshKey]: "editItemHeaderSshKey",
        [CipherType.BankAccount]: "editItemHeaderBankAccount",
        [CipherType.DriversLicense]: "editItemHeaderLicense",
        [CipherType.Passport]: "editItemHeaderPassport",
      },
    };
    const type = this.cipher?.type ?? this.formConfig.cipherType;
    let mode: "view" | "edit" | "new" = "view";

    if (this.params.mode === "form") {
      mode =
        this.formConfig.mode === "edit" || this.formConfig.mode === "partial-edit" ? "edit" : "new";
    }

    const fullTranslation = translation[mode][type];

    this.title = this.i18nService.t(fullTranslation);
  }

  /**
   * Changes the mode of the dialog. When switching to Form mode, the form is initialized first then displayed once ready.
   * @param mode
   * @private
   */
  private async changeMode(mode: VaultItemDialogMode) {
    this.formReady = false;

    if (mode == "form") {
      this.loadForm = true;
      // Wait for the formReadySubject to emit before continuing.
      // This helps prevent flashing an empty dialog while the form is initializing.
      await firstValueFrom(this._formReadySubject);
    } else {
      this.loadForm = false;
    }

    this.params.mode = mode;
    this.updateTitle();
    // Scroll to the top of the dialog content when switching modes.
    this.dialogContent().nativeElement.parentElement.scrollTop = 0;

    // Refocus on title element, the built-in focus management of the dialog only works for the initial open.
    this.dialogComponent().focusHeader();

    // Update the URL query params to reflect the new mode.
    await this.router.navigate([], {
      queryParams: {
        action: mode === "form" ? "edit" : "view",
        itemId: this.cipher?.id,
      },
      queryParamsHandling: "merge",
      replaceUrl: true,
    });
  }

  /**
   * Helper method to delete cipher.
   */
  private async deleteCipher(): Promise<void> {
    const cipherIsUnassigned = this.cipher.isUnassigned;

    // Delete the cipher as an admin when:
    // - The organization allows for owners/admins to manage all collections/items
    // - The cipher is unassigned
    const asAdmin =
      this.params.isAdminConsoleAction &&
      (this.organization?.canEditAllCiphers || cipherIsUnassigned);

    const activeUserId = await firstValueFrom(
      this.accountService.activeAccount$.pipe(map((a) => a?.id)),
    );

    if (this.cipher.isDeleted) {
      await this.cipherService.deleteWithServer(this.cipher.id, activeUserId, asAdmin);
    } else {
      await this.cipherService.softDeleteWithServer(this.cipher.id, activeUserId, asAdmin);
    }
  }

  /**
   * Opens the VaultItemDialog as a modal.
   */
  static open(dialogService: DialogService, params: VaultItemDialogParams) {
    return dialogService.open<VaultItemDialogResult, VaultItemDialogParams>(
      VaultItemDialogComponent,
      {
        data: params,
      },
    );
  }

  /**
   * Opens the VaultItemDialog as a drawer.
   */
  static openDrawer(dialogService: DialogService, params: VaultItemDialogParams) {
    return dialogService.openDrawer<VaultItemDialogResult, VaultItemDialogParams>(
      VaultItemDialogComponent,
      {
        data: params,
      },
    );
  }
}
