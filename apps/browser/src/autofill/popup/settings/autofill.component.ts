import { CommonModule } from "@angular/common";
import { Component, DestroyRef, NgZone, OnInit } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from "@angular/forms";
import { ActivatedRoute, RouterModule } from "@angular/router";
import {
  concatMap,
  filter,
  firstValueFrom,
  map,
  Observable,
  pairwise,
  shareReplay,
  startWith,
  switchMap,
  take,
} from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { NudgesService, NudgeType } from "@bitwarden/angular/vault";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import {
  AutofillOverlayVisibility,
  BrowserClientVendors,
  BrowserShortcutsUris,
  ClearClipboardDelay,
  DisablePasswordManagerUris,
} from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import {
  BrowserClientVendor,
  BrowserShortcutsUri,
  ClearClipboardDelaySetting,
  DisablePasswordManagerUri,
  InlineMenuVisibilitySetting,
} from "@bitwarden/common/autofill/types";
import {
  UriMatchStrategy,
  UriMatchStrategySetting,
} from "@bitwarden/common/models/domain/domain-service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import {
  ButtonModule,
  CalloutModule,
  CardComponent,
  CheckboxModule,
  DialogService,
  FormFieldModule,
  IconButtonModule,
  ItemModule,
  LinkModule,
  SectionComponent,
  SectionHeaderComponent,
  SelectModule,
  TypographyModule,
} from "@bitwarden/components";
import { AdvancedUriOptionDialogComponent } from "@bitwarden/vault";

import { AutofillBrowserSettingsService } from "../../../autofill/services/autofill-browser-settings.service";
import { LockedInlineMenuSettingsService } from "../../../autofill/services/locked-inline-menu-settings.service";
import { BrowserApi } from "../../../platform/browser/browser-api";
import { devFlagEnabled } from "../../../platform/flags";
import { PopOutComponent } from "../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../platform/popup/layout/popup-page.component";

import { FillAssistPopoverComponent } from "./fill-assist-popover/fill-assist-popover.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "autofill.component.html",
  imports: [
    ButtonModule,
    CalloutModule,
    CardComponent,
    CheckboxModule,
    CommonModule,
    FillAssistPopoverComponent,
    FormFieldModule,
    FormsModule,
    IconButtonModule,
    ItemModule,
    JslibModule,
    LinkModule,
    PopOutComponent,
    PopupHeaderComponent,
    PopupPageComponent,
    RouterModule,
    SectionComponent,
    SectionHeaderComponent,
    SelectModule,
    TypographyModule,
    ReactiveFormsModule,
  ],
})
export class AutofillComponent implements OnInit {
  /*
   * Default values set here are used in component state operations
   * until corresponding stored settings have loaded on init.
   */
  protected canOverrideBrowserAutofillSetting: boolean = false;
  protected defaultBrowserAutofillDisabled: boolean = false;
  protected inlineMenuVisibility: InlineMenuVisibilitySetting =
    AutofillOverlayVisibility.OnFieldFocus;
  protected browserClientVendor: BrowserClientVendor = BrowserClientVendors.Unknown;
  protected disablePasswordManagerURI: DisablePasswordManagerUri =
    DisablePasswordManagerUris.Unknown;
  protected browserShortcutsURI: BrowserShortcutsUri = BrowserShortcutsUris.Unknown;
  protected browserClientIsUnknown: boolean;
  private privacyPermissionIsGranted = false;
  protected autofillOnPageLoadFromPolicy$ =
    this.autofillSettingsService.activateAutofillOnPageLoadFromPolicy$;
  protected showSpotlightNudge$: Observable<boolean> = this.accountService.activeAccount$.pipe(
    filter((account): account is Account => account !== null),
    switchMap((account) =>
      this.nudgesService.showNudgeSpotlight$(NudgeType.AutofillNudge, account.id),
    ),
  );
  protected restrictedCardType$: Observable<boolean> =
    this.restrictedItemTypesService.restricted$.pipe(
      map((restrictedTypes) => restrictedTypes.some((type) => type.cipherType === CipherType.Card)),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
  protected showClipboardNotification$: Observable<boolean> =
    this.autofillSettingsService.showClipboardSettingUpdateNotification$;
  protected showClipboardNotificationThisSession = false;
  protected autofillOnPageLoadForm = new FormGroup({
    autofillOnPageLoad: new FormControl(),
    defaultAutofill: new FormControl(),
  });

  /**
   * Gates the settings UI for controlling if `data-bwignore` and
   * `data-bwautofill` attributes should be honored by autofill heuristics.
   */
  protected bitwardenAutofillAttributesSettingsAreAvailable = devFlagEnabled(
    "useBitwardenAutofillAttributes",
  );

  protected additionalOptionsForm = new FormGroup({
    enableFillAssist: new FormControl(),
    honorBitwardenIgnoreAttribute: new FormControl(),
    honorBitwardenAutofillAttribute: new FormControl(),
    enableContextMenuItem: new FormControl(),
    enableAutoTotpCopy: new FormControl(),
    clearClipboard: new FormControl(),
    defaultUriMatch: new FormControl(),
  });

  protected isDefaultUriMatchDisabledByPolicy = false;

  advancedOptionWarningMap: Partial<Record<UriMatchStrategySetting, string>>;
  enableAutofillOnPageLoad: boolean = false;
  enableInlineMenu: boolean = false;
  enableInlineMenuOnIconSelect: boolean = false;
  showInlineMenuIdentities: boolean = true;
  showInlineMenuCards: boolean = true;
  showInlineMenuSshKeys: boolean = true;
  showInlineMenuWhenLocked: boolean = false;
  /** `undefined` when the feature is unavailable. */
  protected readonly filterInlineMenuByFieldValue = toSignal(
    this.autofillSettingsService.filterInlineMenuByFieldValue$,
  );
  autofillOnPageLoadDefault: boolean = false;
  autofillOnPageLoadOptions: { name: string; value: boolean }[];
  enableContextMenuItem: boolean = false;
  enableAutoTotpCopy: boolean = false;
  /** Non-null asserted. */
  clearClipboard!: ClearClipboardDelaySetting;
  clearClipboardOptions: { name: string; value: ClearClipboardDelaySetting }[];
  defaultUriMatch: UriMatchStrategySetting = UriMatchStrategy.Domain;
  uriMatchOptions: { name: string; value: UriMatchStrategySetting | null; disabled?: boolean }[];
  showCardsCurrentTab: boolean = true;
  showIdentitiesCurrentTab: boolean = true;
  /** Non-null asserted. */
  autofillKeyboardHelperText!: string;
  accountSwitcherEnabled: boolean = false;

  constructor(
    private i18nService: I18nService,
    private platformUtilsService: PlatformUtilsService,
    private domainSettingsService: DomainSettingsService,
    private dialogService: DialogService,
    private autofillSettingsService: AutofillSettingsServiceAbstraction,
    private lockedInlineMenuSettingsService: LockedInlineMenuSettingsService,
    private messagingService: MessagingService,
    private vaultSettingsService: VaultSettingsService,
    private destroyRef: DestroyRef,
    private nudgesService: NudgesService,
    private accountService: AccountService,
    private autofillBrowserSettingsService: AutofillBrowserSettingsService,
    private restrictedItemTypesService: RestrictedItemTypesService,
    private route: ActivatedRoute,
    private ngZone: NgZone,
  ) {
    this.autofillOnPageLoadOptions = [
      { name: this.i18nService.t("autoFillOnPageLoadYes"), value: true },
      { name: this.i18nService.t("autoFillOnPageLoadNo"), value: false },
    ];
    this.clearClipboardOptions = [
      { name: i18nService.t("never"), value: ClearClipboardDelay.Never },
      { name: i18nService.t("tenSeconds"), value: ClearClipboardDelay.TenSeconds },
      { name: i18nService.t("twentySeconds"), value: ClearClipboardDelay.TwentySeconds },
      { name: i18nService.t("thirtySeconds"), value: ClearClipboardDelay.ThirtySeconds },
      { name: i18nService.t("oneMinute"), value: ClearClipboardDelay.OneMinute },
      { name: i18nService.t("twoMinutes"), value: ClearClipboardDelay.TwoMinutes },
      { name: i18nService.t("fiveMinutes"), value: ClearClipboardDelay.FiveMinutes },
    ];
    this.uriMatchOptions = [
      { name: i18nService.t("baseDomainOptionRecommended"), value: UriMatchStrategy.Domain },
      { name: i18nService.t("host"), value: UriMatchStrategy.Host },
      { name: i18nService.t("exact"), value: UriMatchStrategy.Exact },
      { name: i18nService.t("never"), value: UriMatchStrategy.Never },
      { name: this.i18nService.t("uriAdvancedOption"), value: null, disabled: true },
      { name: i18nService.t("startsWith"), value: UriMatchStrategy.StartsWith },
      { name: i18nService.t("regEx"), value: UriMatchStrategy.RegularExpression },
    ];
    this.advancedOptionWarningMap = {
      [UriMatchStrategy.StartsWith]: "startsWithAdvancedOptionWarning",
      [UriMatchStrategy.RegularExpression]: "regExAdvancedOptionWarning",
    };

    this.browserClientVendor = BrowserApi.getBrowserClientVendor(window);
    this.disablePasswordManagerURI = DisablePasswordManagerUris[this.browserClientVendor];
    this.browserShortcutsURI = BrowserShortcutsUris[this.browserClientVendor];
    this.browserClientIsUnknown = this.browserClientVendor === BrowserClientVendors.Unknown;

    if (this.route.snapshot.queryParamMap.get("focus") === "fill-assist") {
      this.scrollAndFocusAfterStable();
    }
  }

  // Waits for the zone to stabilize so the controls exist before scrolling.
  // Scroll is instant because smooth's animation window overlaps with this
  // page's async render, letting the target move after the animation locks
  // in its position. viewChild did not resolve reliably here, so elements
  // are looked up by id. takeUntilDestroyed stops the wait if the user
  // navigates away first.
  private scrollAndFocusAfterStable() {
    const run = () => {
      document
        .getElementById("additional-options")
        ?.scrollIntoView({ behavior: "instant", block: "start" });
      // Force the focus ring regardless of input modality where supported.
      // Cast because focusVisible is missing from TypeScript's FocusOptions.
      document.getElementById("fill-assist")?.focus({
        preventScroll: true,
        focusVisible: true,
      } as FocusOptions & { focusVisible?: boolean });
    };
    if (this.ngZone.isStable) {
      run();
      return;
    }
    this.ngZone.onStable.pipe(take(1), takeUntilDestroyed(this.destroyRef)).subscribe(() => run());
  }

  async ngOnInit() {
    this.canOverrideBrowserAutofillSetting = !this.browserClientIsUnknown;

    if (this.canOverrideBrowserAutofillSetting) {
      this.privacyPermissionIsGranted = await this.privacyPermissionGranted();
    }

    this.defaultBrowserAutofillDisabled =
      await this.autofillBrowserSettingsService.isBrowserAutofillSettingOverridden(
        this.browserClientVendor,
      );

    if (
      (await this.autofillBrowserSettingsService.resumeGrantedPendingDefaultPasswordManagerApply(
        this.browserClientVendor,
      )) !== null
    ) {
      this.defaultBrowserAutofillDisabled =
        await this.autofillBrowserSettingsService.isBrowserAutofillSettingOverridden(
          this.browserClientVendor,
        );
    }

    this.inlineMenuVisibility = await firstValueFrom(
      this.autofillSettingsService.inlineMenuVisibility$,
    );

    this.showInlineMenuIdentities = await firstValueFrom(
      this.autofillSettingsService.showInlineMenuIdentities$,
    );

    this.showInlineMenuCards = await firstValueFrom(
      this.autofillSettingsService.showInlineMenuCards$,
    );

    this.showInlineMenuSshKeys = await firstValueFrom(
      this.autofillSettingsService.showInlineMenuSshKeys$,
    );

    this.enableInlineMenuOnIconSelect =
      this.inlineMenuVisibility === AutofillOverlayVisibility.OnButtonClick;

    this.enableInlineMenu =
      this.inlineMenuVisibility === AutofillOverlayVisibility.OnFieldFocus ||
      this.enableInlineMenuOnIconSelect;

    this.showInlineMenuWhenLocked = await firstValueFrom(
      this.lockedInlineMenuSettingsService.activeUserEnabled$,
    );

    this.autofillSettingsService.activateAutofillOnPageLoadFromPolicy$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        value
          ? this.autofillOnPageLoadForm.controls.autofillOnPageLoad.disable({ emitEvent: false })
          : this.autofillOnPageLoadForm.controls.autofillOnPageLoad.enable({ emitEvent: false });
      });

    this.enableAutofillOnPageLoad = await firstValueFrom(
      this.autofillSettingsService.autofillOnPageLoad$,
    );

    this.autofillOnPageLoadForm.controls.autofillOnPageLoad.patchValue(
      this.enableAutofillOnPageLoad,
      { emitEvent: false },
    );

    this.autofillOnPageLoadDefault = await firstValueFrom(
      this.autofillSettingsService.autofillOnPageLoadDefault$,
    );

    if (this.enableAutofillOnPageLoad === false) {
      this.autofillOnPageLoadForm.controls.defaultAutofill.disable();
    }

    this.autofillOnPageLoadForm.controls.defaultAutofill.patchValue(
      this.autofillOnPageLoadDefault,
      { emitEvent: false },
    );

    this.autofillOnPageLoadForm.controls.autofillOnPageLoad.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        void this.autofillSettingsService.setAutofillOnPageLoad(value);
        this.enableDefaultAutofillControl(value);
      });

    this.autofillOnPageLoadForm.controls.defaultAutofill.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        void this.autofillSettingsService.setAutofillOnPageLoadDefault(value);
      });

    /** Additional options form */

    // Seed from the resolved state so the checkbox reflects effective behavior
    // — a pristine member whose org enables the fill assist policy sees "on"
    const enableFillAssist = await firstValueFrom(
      this.domainSettingsService.resolvedEnableFillAssist$,
    );

    this.additionalOptionsForm.controls.enableFillAssist.patchValue(enableFillAssist, {
      emitEvent: false,
    });

    this.additionalOptionsForm.controls.enableFillAssist.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        void this.domainSettingsService.setEnableFillAssist(value);
      });

    const honorBitwardenIgnoreAttribute = await firstValueFrom(
      this.autofillSettingsService.honorBitwardenIgnoreAttribute$,
    );

    this.additionalOptionsForm.controls.honorBitwardenIgnoreAttribute.patchValue(
      honorBitwardenIgnoreAttribute,
      { emitEvent: false },
    );

    this.additionalOptionsForm.controls.honorBitwardenIgnoreAttribute.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        void this.autofillSettingsService.setHonorBitwardenIgnoreAttribute(value);
      });

    const honorBitwardenAutofillAttribute = await firstValueFrom(
      this.autofillSettingsService.honorBitwardenAutofillAttribute$,
    );

    this.additionalOptionsForm.controls.honorBitwardenAutofillAttribute.patchValue(
      honorBitwardenAutofillAttribute,
      { emitEvent: false },
    );

    this.additionalOptionsForm.controls.honorBitwardenAutofillAttribute.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        void this.autofillSettingsService.setHonorBitwardenAutofillAttribute(value);
      });

    this.enableContextMenuItem = await firstValueFrom(
      this.autofillSettingsService.enableContextMenu$,
    );

    this.additionalOptionsForm.controls.enableContextMenuItem.patchValue(
      this.enableContextMenuItem,
      { emitEvent: false },
    );

    this.enableAutoTotpCopy = await firstValueFrom(this.autofillSettingsService.autoCopyTotp$);

    this.additionalOptionsForm.controls.enableAutoTotpCopy.patchValue(this.enableAutoTotpCopy, {
      emitEvent: false,
    });

    this.clearClipboard = await firstValueFrom(this.autofillSettingsService.clearClipboardDelay$);

    this.additionalOptionsForm.controls.clearClipboard.patchValue(this.clearClipboard, {
      emitEvent: false,
    });

    const defaultUriMatch = await firstValueFrom(
      this.domainSettingsService.resolvedDefaultUriMatchStrategy$,
    );
    this.defaultUriMatch = defaultUriMatch == null ? UriMatchStrategy.Domain : defaultUriMatch;

    this.additionalOptionsForm.controls.defaultUriMatch.patchValue(this.defaultUriMatch, {
      emitEvent: false,
    });

    this.applyUriMatchPolicy();

    this.additionalOptionsForm.controls.enableContextMenuItem.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        void this.autofillSettingsService.setEnableContextMenu(value);
        this.messagingService.send("bgUpdateContextMenu");
      });

    this.additionalOptionsForm.controls.enableAutoTotpCopy.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        void this.autofillSettingsService.setAutoCopyTotp(value);
      });

    this.additionalOptionsForm.controls.clearClipboard.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        void this.autofillSettingsService.setClearClipboardDelay(value);
      });

    this.additionalOptionsForm.controls.defaultUriMatch.valueChanges
      .pipe(
        startWith(this.defaultUriMatch),
        pairwise(),
        concatMap(([previous, current]) => this.handleAdvancedMatch(previous, current)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    const command = await this.platformUtilsService.getAutofillKeyboardShortcut();
    await this.setAutofillKeyboardHelperText(command);

    this.showCardsCurrentTab = await firstValueFrom(this.vaultSettingsService.showCardsCurrentTab$);

    this.showIdentitiesCurrentTab = await firstValueFrom(
      this.vaultSettingsService.showIdentitiesCurrentTab$,
    );

    // Show clipboard notification on first visit, mark as dismissed for future visits
    const shouldShowNotification = await firstValueFrom(this.showClipboardNotification$);

    if (shouldShowNotification) {
      // Show it for THIS page session
      this.showClipboardNotificationThisSession = true;

      // Mark as dismissed in storage (so it won't show on future visits)
      await this.autofillSettingsService.setClipboardSettingUpdatedNotificationDismissed(true);
    }
  }

  get browserClientVendorExtended() {
    if (this.browserClientVendor !== BrowserClientVendors.Unknown) {
      return this.browserClientVendor;
    }
    if (this.platformUtilsService.isSafari()) {
      return "Safari";
    }
    return BrowserClientVendors.Unknown;
  }

  get spotlightButtonText() {
    if (this.browserClientVendorExtended === BrowserClientVendors.Unknown) {
      return this.i18nService.t("turnOffAutofill");
    }
    return this.i18nService.t("turnOffBrowserAutofill", this.browserClientVendorExtended);
  }

  async dismissSpotlight() {
    await this.nudgesService.dismissNudge(
      NudgeType.AutofillNudge,
      await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId)),
    );
  }

  async updateInlineMenuVisibility() {
    if (!this.enableInlineMenu) {
      this.enableInlineMenuOnIconSelect = false;
    }

    const newInlineMenuVisibilityValue = this.enableInlineMenuOnIconSelect
      ? AutofillOverlayVisibility.OnButtonClick
      : this.enableInlineMenu
        ? AutofillOverlayVisibility.OnFieldFocus
        : AutofillOverlayVisibility.Off;

    await this.autofillSettingsService.setInlineMenuVisibility(newInlineMenuVisibilityValue);

    // No need to initiate browser permission request if a feature is being turned off
    if (newInlineMenuVisibilityValue !== AutofillOverlayVisibility.Off) {
      await this.requestPrivacyPermission();
    }
  }
  async getAutofillOnPageLoadFromPolicy() {
    await firstValueFrom(this.autofillOnPageLoadFromPolicy$);
  }

  enableDefaultAutofillControl(enable: boolean = true) {
    if (enable) {
      this.autofillOnPageLoadForm.controls.defaultAutofill.enable();
    } else {
      this.autofillOnPageLoadForm.controls.defaultAutofill.disable();
    }
  }

  private async setAutofillKeyboardHelperText(command: string) {
    if (command) {
      this.autofillKeyboardHelperText = this.i18nService.t("autofillLoginShortcutText", command);
    } else {
      this.autofillKeyboardHelperText = this.i18nService.t("autofillLoginShortcutNotSet");
    }
  }

  protected async openURI(event: Event, uri: BrowserShortcutsUri | DisablePasswordManagerUri) {
    event.preventDefault();

    // If the destination is a password management settings page, ask the user to confirm before proceeding
    if (uri === DisablePasswordManagerUris[this.browserClientVendor]) {
      await this.dialogService.openSimpleDialog({
        ...(uri === DisablePasswordManagerUris.Unknown
          ? {
              content: { key: "confirmContinueToHelpCenterPasswordManagementContent" },
              title: { key: "confirmContinueToHelpCenter" },
            }
          : {
              content: { key: "confirmContinueToBrowserPasswordManagementSettingsContent" },
              title: { key: "confirmContinueToBrowserSettingsTitle" },
            }),
        acceptButtonText: { key: "continue" },
        acceptAction: async () => {
          await BrowserApi.createNewTab(uri);
        },
        cancelButtonText: { key: "cancel" },
        type: "info",
      });

      return;
    }

    // If the destination is a browser shortcut settings page, ask the user to confirm before proceeding
    if (uri === BrowserShortcutsUris[this.browserClientVendor]) {
      await this.dialogService.openSimpleDialog({
        ...(uri === BrowserShortcutsUris.Unknown
          ? {
              content: { key: "confirmContinueToHelpCenterKeyboardShortcutsContent" },
              title: { key: "confirmContinueToHelpCenter" },
            }
          : {
              content: { key: "confirmContinueToBrowserKeyboardShortcutSettingsContent" },
              title: { key: "confirmContinueToBrowserSettingsTitle" },
            }),
        acceptButtonText: { key: "continue" },
        acceptAction: async () => {
          await BrowserApi.createNewTab(uri);
        },
        cancelButtonText: { key: "cancel" },
        type: "info",
      });

      return;
    }

    await BrowserApi.createNewTab(uri);
  }

  async requestPrivacyPermission() {
    if (
      this.inlineMenuVisibility === AutofillOverlayVisibility.Off ||
      !this.canOverrideBrowserAutofillSetting ||
      this.defaultBrowserAutofillDisabled
    ) {
      return;
    }

    await this.dialogService.openSimpleDialog({
      title: { key: "overrideDefaultBrowserAutofillTitle" },
      content: { key: "overrideDefaultBrowserAutofillDescription" },
      acceptButtonText: { key: "continue" },
      acceptAction: async () => await this.handleOverrideDialogAccept(),
      cancelButtonText: { key: "cancel" },
      type: "info",
    });
  }

  async updateDefaultBrowserAutofillDisabled() {
    if (
      BrowserApi.isFirefox &&
      this.defaultBrowserAutofillDisabled &&
      !this.privacyPermissionIsGranted
    ) {
      void this.autofillBrowserSettingsService.requestPrivacyPermissionFromUserGesture();
      await this.autofillBrowserSettingsService.completeFirefoxPopupPermissionFlow(window);

      return;
    }

    const privacyPermissionGranted = await this.privacyPermissionGranted();
    this.privacyPermissionIsGranted = privacyPermissionGranted;
    if (!this.defaultBrowserAutofillDisabled && !privacyPermissionGranted) {
      return;
    }

    if (!privacyPermissionGranted) {
      const granted =
        await this.autofillBrowserSettingsService.ensurePrivacyPermissionForOverride();
      if (!granted) {
        await this.dialogService.openSimpleDialog({
          title: { key: "privacyPermissionAdditionNotGrantedTitle" },
          content: { key: "privacyPermissionAdditionNotGrantedDescription" },
          acceptButtonText: { key: "ok" },
          cancelButtonText: null,
          type: "warning",
        });
        this.defaultBrowserAutofillDisabled = false;

        return;
      }

      this.privacyPermissionIsGranted = true;
    }

    await BrowserApi.updateDefaultBrowserAutofillSettings(!this.defaultBrowserAutofillDisabled);
    this.autofillBrowserSettingsService.setDefaultBrowserAutofillDisabled(
      this.defaultBrowserAutofillDisabled,
    );
  }

  private handleOverrideDialogAccept = async () => {
    this.defaultBrowserAutofillDisabled = true;
    await this.updateDefaultBrowserAutofillDisabled();
  };

  private applyUriMatchPolicy() {
    this.domainSettingsService.defaultUriMatchStrategyPolicy$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        if (value !== null) {
          this.isDefaultUriMatchDisabledByPolicy = true;
          this.additionalOptionsForm.controls.defaultUriMatch.disable({ emitEvent: false });
        } else {
          this.isDefaultUriMatchDisabledByPolicy = false;
          this.additionalOptionsForm.controls.defaultUriMatch.enable({ emitEvent: false });
        }
      });
  }

  private async handleAdvancedMatch(
    previous: UriMatchStrategySetting | null,
    current: UriMatchStrategySetting | null,
  ): Promise<void> {
    const valueChange = previous !== current;
    const isAdvanced =
      current === UriMatchStrategy.StartsWith || current === UriMatchStrategy.RegularExpression;
    if (!valueChange || !isAdvanced) {
      if (current !== null) {
        await this.domainSettingsService.setDefaultUriMatchStrategy(current);
      }
      return;
    }
    const contentKey = this.advancedOptionWarningMap[current];
    if (!contentKey) {
      return;
    }
    AdvancedUriOptionDialogComponent.open(this.dialogService, {
      contentKey,
      onContinue: async () => {
        this.additionalOptionsForm.controls.defaultUriMatch.setValue(current);
        await this.domainSettingsService.setDefaultUriMatchStrategy(current);
      },
      onCancel: async () => {
        this.additionalOptionsForm.controls.defaultUriMatch.setValue(previous);
        if (previous !== null) {
          await this.domainSettingsService.setDefaultUriMatchStrategy(previous);
        }
      },
    });
  }

  async privacyPermissionGranted(): Promise<boolean> {
    return await BrowserApi.permissionsGranted(["privacy"]);
  }

  async updateShowCardsCurrentTab() {
    await this.vaultSettingsService.setShowCardsCurrentTab(this.showCardsCurrentTab);
  }

  async updateShowIdentitiesCurrentTab() {
    await this.vaultSettingsService.setShowIdentitiesCurrentTab(this.showIdentitiesCurrentTab);
  }

  async updateShowInlineMenuCards() {
    await this.autofillSettingsService.setShowInlineMenuCards(this.showInlineMenuCards);
  }

  async updateShowInlineMenuIdentities() {
    await this.autofillSettingsService.setShowInlineMenuIdentities(this.showInlineMenuIdentities);
  }

  async updateShowInlineMenuSshKeys() {
    await this.autofillSettingsService.setShowInlineMenuSshKeys(this.showInlineMenuSshKeys);
  }

  async updateFilterInlineMenuByFieldValue(newValue: boolean) {
    await this.autofillSettingsService.setFilterInlineMenuByFieldValue(newValue);
  }

  /**
   * Turning this on stores logins' names, usernames and website URIs unencrypted, so the user
   * confirms the trade-off first.
   */
  async updateShowInlineMenuWhenLocked() {
    if (this.showInlineMenuWhenLocked) {
      const confirmed = await this.dialogService.openSimpleDialog({
        title: { key: "showInlineMenuWhenLockedConfirmTitle" },
        content: { key: "showInlineMenuWhenLockedConfirmDesc" },
        acceptButtonText: { key: "turnOn" },
        cancelButtonText: { key: "cancel" },
        type: "warning",
      });

      if (!confirmed) {
        this.showInlineMenuWhenLocked = false;
        return;
      }
    }

    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    await this.lockedInlineMenuSettingsService.setEnabled(userId, this.showInlineMenuWhenLocked);
  }

  getMatchHints() {
    const hints = ["uriMatchDefaultStrategyHint"];
    const strategy = this.additionalOptionsForm.get("defaultUriMatch")
      ?.value as UriMatchStrategySetting;
    if (
      strategy === UriMatchStrategy.StartsWith ||
      strategy === UriMatchStrategy.RegularExpression
    ) {
      const hint = this.advancedOptionWarningMap[strategy];
      if (hint) {
        hints.push(hint);
      }
    }
    return hints;
  }

  /** Navigates the user from the Autofill Nudge to the proper destination based on their browser. */
  async disableBrowserAutofillSettingsFromNudge(event: Event) {
    // When we can programmatically disable the autofill setting, do that first
    // otherwise open the appropriate URI for the browser
    if (this.canOverrideBrowserAutofillSetting) {
      this.defaultBrowserAutofillDisabled = true;
      await this.updateDefaultBrowserAutofillDisabled();
      await this.nudgesService.dismissNudge(
        NudgeType.AutofillNudge,
        await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId)),
      );
    } else {
      await this.openURI(event, this.disablePasswordManagerURI);
    }
  }

  async dismissClipboardNotification() {
    this.showClipboardNotificationThisSession = false;
    await this.autofillSettingsService.setClipboardSettingUpdatedNotificationDismissed(true);

    // Scroll to the clear clipboard field
    setTimeout(() => {
      const element = document.getElementById("clearClipboardField");
      element?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
  }
}
