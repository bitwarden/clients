// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import { Component, inject } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { firstValueFrom, Observable, switchMap, of } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { BrowserPremiumUpgradePromptService } from "@bitwarden/browser/billing/popup/services/browser-premium-upgrade-prompt.service";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import {
  AUTOFILL_ID,
  COPY_PASSWORD_ID,
  COPY_USERNAME_ID,
  COPY_VERIFICATION_CODE_ID,
  SHOW_AUTOFILL_BUTTON,
  UPDATE_PASSWORD,
} from "@bitwarden/common/autofill/constants";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { EventCollectionService, EventType } from "@bitwarden/common/dirt/event-logs";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { ViewPasswordHistoryService } from "@bitwarden/common/vault/abstractions/view-password-history.service";
import { CipherRepromptType, CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { CipherViewLikeUtils } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { filterOutNullish } from "@bitwarden/common/vault/utils/observable-utilities";
import {
  RestrictedCipherAction,
  RestrictedCipherPolicy,
} from "@bitwarden/common/vault/utils/restricted-cipher-policy";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  ChipActionComponent,
  DialogService,
  IconButtonModule,
  SearchModule,
  ToastService,
} from "@bitwarden/components";
import { ShareButtonComponent } from "@bitwarden/tools-share";
import {
  ArchiveCipherUtilitiesService,
  CipherViewComponent,
  CopyCipherFieldService,
  PasswordRepromptService,
  REVEALABLE_CIPHERS,
  RevealableCiphers,
} from "@bitwarden/vault";

import { sendExtensionMessage } from "../../../../../autofill/utils/index";
import { BrowserApi } from "../../../../../platform/browser/browser-api";
import BrowserPopupUtils from "../../../../../platform/browser/browser-popup-utils";
import { PopOutComponent } from "../../../../../platform/popup/components/pop-out.component";
import { PopupFooterComponent } from "../../../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../../platform/popup/layout/popup-page.component";
import { PopupRouterCacheService } from "../../../../../platform/popup/view-cache/popup-router-cache.service";
import { BrowserViewPasswordHistoryService } from "../../../services/browser-view-password-history.service";
import {
  ROUTES_AFTER_EDIT_DELETION,
  VaultPopupAfterDeletionNavigationService,
} from "../../../services/vault-popup-after-deletion-navigation.service";
import { VaultPopupAutofillService } from "../../../services/vault-popup-autofill.service";
import { closeViewVaultItemPopout, VaultPopoutType } from "../../../utils/vault-popout-window";
import {
  AutofillConfirmationDialogComponent,
  AutofillConfirmationDialogResult,
} from "../autofill-confirmation-dialog/autofill-confirmation-dialog.component";

/**
 * The types of actions that can be triggered when loading the view vault item popout via the
 * extension ContextMenu. See context-menu-clicked-handler.ts for more information.
 */
type LoadAction =
  | typeof AUTOFILL_ID
  | typeof SHOW_AUTOFILL_BUTTON
  | typeof COPY_USERNAME_ID
  | typeof COPY_PASSWORD_ID
  | typeof COPY_VERIFICATION_CODE_ID
  | typeof UPDATE_PASSWORD;

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-view",
  templateUrl: "view.component.html",
  imports: [
    CommonModule,
    SearchModule,
    JslibModule,
    FormsModule,
    ButtonModule,
    PopupPageComponent,
    PopupHeaderComponent,
    PopupFooterComponent,
    IconButtonModule,
    CipherViewComponent,
    AsyncActionsModule,
    PopOutComponent,
    CalloutModule,
    ChipActionComponent,
    ShareButtonComponent,
  ],
  providers: [
    { provide: ViewPasswordHistoryService, useClass: BrowserViewPasswordHistoryService },
    { provide: PremiumUpgradePromptService, useClass: BrowserPremiumUpgradePromptService },
  ],
})
export class ViewComponent {
  private readonly configService = inject(ConfigService);

  private activeUserId: UserId;
  /** The cipher the route names, known before its view loads. */
  private openCipherId?: CipherId;

  headerText: string;
  /** The shown view: the revealed view of a restricted cipher while one exists, else the stored one. */
  cipher: CipherView;
  /** The stored copy, which stays restricted while {@link cipher} is its revealed view. */
  private storedCipher: CipherView;
  protected readonly RestrictedCipherAction = RestrictedCipherAction;
  private readonly revealedCipherService = inject(RevealedCipherService);
  private readonly revealableCiphers = inject<RevealableCiphers>(REVEALABLE_CIPHERS, {
    optional: true,
  });
  organization$: Observable<Organization>;
  canDeleteCipher$: Observable<boolean>;
  collections$: Observable<CollectionView[]>;
  loadAction: LoadAction;
  senderTabId?: number;
  routeAfterDeletion?: ROUTES_AFTER_EDIT_DELETION;

  private readonly autofillAllowed = toSignal(this.vaultPopupAutofillService.autofillAllowed$);
  private readonly pm32009NewItemTypesEnabled = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PM32009NewItemTypes),
    { initialValue: false },
  );
  private uriMatchStrategy$ = this.domainSettingsService.resolvedDefaultUriMatchStrategy$;
  protected showFooter$: Observable<boolean>;
  protected userCanArchive$ = this.accountService.activeAccount$
    .pipe(getUserId)
    .pipe(switchMap((userId) => this.archiveService.userCanArchive$(userId)));

  /** The ciphers being revealed now. The page shows a spinner while the open one is. */
  private readonly revealingIds = toSignal(
    this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap(
        (userId) => this.revealableCiphers?.revealing$?.(userId) ?? of(new Set<CipherId>()),
      ),
    ),
    { initialValue: new Set<CipherId>() },
  );
  constructor(
    private passwordRepromptService: PasswordRepromptService,
    private route: ActivatedRoute,
    private router: Router,
    private i18nService: I18nService,
    private cipherService: CipherService,
    private dialogService: DialogService,
    private logService: LogService,
    private toastService: ToastService,
    private vaultPopupAutofillService: VaultPopupAutofillService,
    private accountService: AccountService,
    private eventCollectionService: EventCollectionService,
    private popupRouterCacheService: PopupRouterCacheService,
    protected cipherAuthorizationService: CipherAuthorizationService,
    private copyCipherFieldService: CopyCipherFieldService,
    private archiveService: CipherArchiveService,
    private archiveCipherUtilsService: ArchiveCipherUtilitiesService,
    private domainSettingsService: DomainSettingsService,
    private afterDeletionNavigationService: VaultPopupAfterDeletionNavigationService,
  ) {
    this.subscribeToParams();
  }

  subscribeToParams(): void {
    this.route.queryParams
      .pipe(
        switchMap(async (params) => {
          this.loadAction = params.action;
          this.openCipherId = params.cipherId;
          this.senderTabId = params.senderTabId ? parseInt(params.senderTabId, 10) : undefined;
          this.routeAfterDeletion = params.routeAfterDeletion
            ? params.routeAfterDeletion
            : undefined;

          this.activeUserId = await firstValueFrom(
            this.accountService.activeAccount$.pipe(getUserId),
          );

          const stored = await this.getCipherData(params.cipherId, this.activeUserId);
          const cipher = await this.initialView(stored);
          this.headerText = this.setHeader(cipher.type);

          // Handling the load action needs to take place before setting `this.cipher`,
          // This is important for scenarios where the action requires a password re-prompt.
          // For those instances, no cipher details should be shown behind the re-prompt dialog until the password has been verified.
          if (this.loadAction) {
            const success = await this._handleLoadAction(this.loadAction, cipher, this.senderTabId);

            // When the action is not successful and the cipher has a reprompt enabled,
            // The cipher details can flash on the screen before the popout closes,
            // pass `null` to prevent this.
            if (
              [AUTOFILL_ID, COPY_PASSWORD_ID, COPY_VERIFICATION_CODE_ID].includes(
                this.loadAction,
              ) &&
              success === false &&
              cipher.reprompt !== CipherRepromptType.None
            ) {
              return null;
            }
          }

          await this.eventCollectionService.collect(
            EventType.Cipher_ClientViewed,
            cipher.id,
            false,
            cipher.organizationId,
          );

          return stored;
        }),
        filterOutNullish(),
        // Swaps the revealed view in and out in place as a lease on a restricted cipher starts or ends.
        switchMap((stored) => {
          this.storedCipher = stored;
          return this.revealedCipherService.displayView$(this.activeUserId, stored);
        }),
        switchMap(async (cipher) => {
          this.cipher = cipher;

          this.canDeleteCipher$ = this.cipherAuthorizationService.canDeleteCipher$(
            this.storedCipher,
          );

          this.showFooter$ = of(
            cipher &&
              (!cipher.isDeleted ||
                (cipher.isDeleted && (cipher.permissions.restore || cipher.permissions.delete))),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  setHeader(type: CipherType) {
    const newItemTypesEnabled = this.pm32009NewItemTypesEnabled();
    const translation = {
      [CipherType.Login]: "viewItemHeaderLoginSentenceCase",
      [CipherType.Card]: "viewItemHeaderCardSentenceCase",
      [CipherType.Identity]: "viewItemHeaderIdentitySentenceCase",
      [CipherType.SecureNote]: newItemTypesEnabled
        ? "viewItemHeaderSecureNote"
        : "viewItemHeaderNoteSentenceCase",
      [CipherType.SshKey]: "viewItemHeaderSshKey",
      [CipherType.BankAccount]: "viewItemHeaderBankAccount",
      [CipherType.DriversLicense]: "viewItemHeaderLicense",
      [CipherType.Passport]: "viewItemHeaderPassport",
    };
    return this.i18nService.t(translation[type]);
  }

  async getCipherData(id: string, userId: UserId) {
    const [cipher] = await this.cipherService.getAllDecryptedForIdsIncludingRestricted(userId, [
      id,
    ]);
    return cipher;
  }

  /** Edit shows disabled while the restricted-cipher rule blocks it. */
  protected canEdit(): boolean {
    return this.allows(RestrictedCipherAction.Edit);
  }

  protected canRestore(): boolean {
    return (
      this.cipher.isDeleted &&
      this.cipher.permissions.restore &&
      this.allows(RestrictedCipherAction.Restore)
    );
  }

  /** True while the cipher the route names is being revealed. */
  protected revealing(): boolean {
    return this.openCipherId != null && this.revealingIds().has(this.openCipherId);
  }

  /**
   * The view the page starts from. A load action runs on it, so a restricted cipher the user may
   * reveal now is revealed first.
   */
  private async initialView(stored: CipherView): Promise<CipherView> {
    if (this.loadAction != null && RestrictedCipherPolicy.isRestricted(stored)) {
      const revealable = await firstValueFrom(
        this.revealableCiphers?.revealable$(this.activeUserId) ?? of(new Set<CipherId>()),
      );
      if (revealable.has(stored.id as CipherId)) {
        return (
          (await this.revealedCipherService.getOrReveal(
            this.activeUserId,
            stored.id as CipherId,
          )) ?? stored
        );
      }
    }
    return firstValueFrom(this.revealedCipherService.displayView$(this.activeUserId, stored));
  }

  /** False when the restricted-cipher rule blocks the action. */
  protected allows(action: RestrictedCipherAction): boolean {
    const stored = this.storedCipher ?? this.cipher;
    const revealedView = this.cipher === stored ? undefined : this.cipher;
    return RestrictedCipherPolicy.allows(stored, action, revealedView);
  }

  async editCipher() {
    if (this.cipher.isDeleted) {
      return false;
    }
    void this.router.navigate(["/edit-cipher"], {
      queryParams: {
        cipherId: this.cipher.id,
        type: this.cipher.type,
        isNew: false,
        routeAfterDeletion: this.routeAfterDeletion,
      },
    });
    return true;
  }

  delete = async (): Promise<boolean> => {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "deleteItem" },
      content: {
        key: this.cipher.isDeleted ? "permanentlyDeleteItemConfirmation" : "deleteItemConfirmation",
      },
      type: "warning",
    });

    if (!confirmed) {
      return false;
    }

    try {
      await this.deleteCipher();
    } catch (e) {
      this.logService.error(e);
      return false;
    }

    await this.afterDeletionNavigationService.navigateAfterDeletion(this.routeAfterDeletion);

    this.toastService.showToast({
      variant: "success",
      title: null,
      message: this.i18nService.t(this.cipher.isDeleted ? "permanentlyDeletedItem" : "deletedItem"),
    });

    return true;
  };

  restore = async (): Promise<void> => {
    let toastMessage;
    try {
      await this.cipherService.restoreWithServer(this.cipher.id, this.activeUserId);
    } catch (e) {
      this.logService.error(e);
    }

    if (this.cipher.archivedDate) {
      toastMessage = this.i18nService.t("archivedItemRestored");
    } else {
      toastMessage = this.i18nService.t("restoredItem");
    }

    await this.popupRouterCacheService.back();
    this.toastService.showToast({
      variant: "success",
      title: null,
      message: toastMessage,
    });
  };

  archive = async () => {
    const cipherResponse = await this.archiveCipherUtilsService.archiveCipher(this.cipher, true);

    if (!cipherResponse) {
      return;
    }
    this.cipher.archivedDate = new Date(cipherResponse.archivedDate);
  };

  unarchive = async () => {
    const cipherResponse = await this.archiveCipherUtilsService.unarchiveCipher(this.cipher);

    if (!cipherResponse) {
      return;
    }
    this.cipher.archivedDate = null;
  };

  protected deleteCipher() {
    return this.cipher.isDeleted
      ? this.cipherService.deleteWithServer(this.cipher.id, this.activeUserId)
      : this.cipherService.softDeleteWithServer(this.cipher.id, this.activeUserId);
  }

  showAutofillButton(): boolean {
    if (!this.autofillAllowed()) {
      return false;
    }

    const validAutofillType = (
      [CipherType.Login, CipherType.Card, CipherType.Identity, CipherType.SshKey] as CipherType[]
    ).includes(CipherViewLikeUtils.getType(this.cipher));

    // A restricted cipher without a revealed view has nothing to fill.
    return (
      validAutofillType &&
      !RestrictedCipherPolicy.isRestricted(this.cipher) &&
      !(this.cipher.isArchived || this.cipher.isDeleted)
    );
  }

  async doAutofill() {
    //for non login types that are still auto-fillable
    if (CipherViewLikeUtils.getType(this.cipher) !== CipherType.Login) {
      await this.vaultPopupAutofillService.doAutofill(this.cipher, true, true);
      return;
    }

    //this tab checking should be moved into the vault-popup-autofill service in case the current tab is changed
    //ticket: https://bitwarden.atlassian.net/browse/PM-32467
    const currentTab = await firstValueFrom(this.vaultPopupAutofillService.currentAutofillTab$);

    if (!currentTab?.url) {
      await this.dialogService.openSimpleDialog({
        title: { key: "error" },
        content: { key: "errorGettingAutoFillData" },
        type: "danger",
      });
      return;
    }

    if (await this._domainMatched(currentTab)) {
      await this.vaultPopupAutofillService.doAutofill(this.cipher, true, true);
      return;
    }

    const ref = AutofillConfirmationDialogComponent.open(this.dialogService, {
      data: {
        currentUrl: currentTab?.url || "",
        savedUris: this.cipher.login?.uris?.filter((u) => u.uri) ?? [],
        // Adding the URL saves the cipher outside the edit form, which a restricted cipher refuses.
        viewOnly:
          !this.cipher.edit ||
          RestrictedCipherPolicy.isRestricted(this.storedCipher ?? this.cipher),
      },
    });

    const result = await firstValueFrom(ref.closed);

    switch (result) {
      case AutofillConfirmationDialogResult.Canceled:
        return;
      case AutofillConfirmationDialogResult.AutofilledOnly:
        await this.vaultPopupAutofillService.doAutofill(this.cipher, true, true);
        return;
      case AutofillConfirmationDialogResult.AutofillAndUrlAdded:
        await this.vaultPopupAutofillService.doAutofillAndSave(this.cipher, true, true);
        return;
    }
  }

  private async _domainMatched(currentTab: chrome.tabs.Tab): Promise<boolean> {
    const equivalentDomains = await firstValueFrom(
      this.domainSettingsService.getUrlEquivalentDomains(currentTab?.url),
    );
    const defaultMatch = await firstValueFrom(
      this.domainSettingsService.resolvedDefaultUriMatchStrategy$,
    );

    return CipherViewLikeUtils.matchesUri(
      this.cipher,
      currentTab?.url,
      equivalentDomains,
      defaultMatch,
    );
  }

  /**
   * Handles the load action for the view vault item popout. These actions are typically triggered
   * via the extension context menu. It is necessary to render the view for items that have password
   * reprompt enabled.
   * @param loadAction
   * @param cipher - The cipher being viewed, passed as a param because `this.cipher` may not be set yet.
   * @param senderTabId
   * @private
   */
  private async _handleLoadAction(
    loadAction: LoadAction,
    cipher: CipherView,
    senderTabId?: number,
  ): Promise<void | boolean> {
    let actionSuccess = false;

    switch (loadAction) {
      case SHOW_AUTOFILL_BUTTON:
        // This action simply shows the cipher view, no need to do anything.
        if (
          cipher.reprompt !== CipherRepromptType.None &&
          !(await this.passwordRepromptService.showPasswordPrompt())
        ) {
          await closeViewVaultItemPopout(`${VaultPopoutType.viewVaultItem}_${cipher.id}`);
        }
        return;
      case AUTOFILL_ID:
        actionSuccess = await this.vaultPopupAutofillService.doAutofill(cipher, false);
        break;
      case COPY_USERNAME_ID:
        actionSuccess = await this.copyCipherFieldService.copy(
          cipher.login.username,
          "username",
          cipher,
        );
        break;
      case COPY_PASSWORD_ID:
        actionSuccess = await this.copyCipherFieldService.copy(
          cipher.login.password,
          "password",
          cipher,
        );
        break;
      case COPY_VERIFICATION_CODE_ID:
        actionSuccess = await this.copyCipherFieldService.copy(cipher.login.totp, "totp", cipher);
        break;
      case UPDATE_PASSWORD: {
        const repromptSuccess = await this.passwordRepromptService.showPasswordPrompt();

        const tab = await BrowserApi.getTab(senderTabId);
        await sendExtensionMessage("bgHandleReprompt", {
          tab,
          cipherId: cipher.id,
          success: repromptSuccess,
        });

        await closeViewVaultItemPopout(`${VaultPopoutType.viewVaultItem}_${cipher.id}`);

        break;
      }
    }

    if (BrowserPopupUtils.inPopout(window)) {
      setTimeout(
        async () => {
          if (
            BrowserPopupUtils.inSingleActionPopout(window, VaultPopoutType.viewVaultItem) &&
            senderTabId
          ) {
            await BrowserApi.focusTab(senderTabId);
            await closeViewVaultItemPopout(`${VaultPopoutType.viewVaultItem}_${cipher.id}`);
          } else {
            await this.popupRouterCacheService.back();
          }
        },
        actionSuccess ? 1000 : 0,
      );
    }

    return actionSuccess;
  }
}
