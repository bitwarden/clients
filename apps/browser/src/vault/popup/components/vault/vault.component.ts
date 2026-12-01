import { LiveAnnouncer } from "@angular/cdk/a11y";
import { ScrollingModule } from "@angular/cdk/scrolling";
import { CommonModule } from "@angular/common";
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  OnDestroy,
  OnInit,
  signal,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router, RouterModule } from "@angular/router";
import {
  BehaviorSubject,
  combineLatest,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  map,
  Observable,
  shareReplay,
  startWith,
  switchMap,
  take,
  tap,
  withLatestFrom,
} from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { PremiumUpgradeDialogComponent } from "@bitwarden/angular/billing/components";
import {
  PremiumTrialEndPromptService,
  PremiumTrialChipComponent,
} from "@bitwarden/angular/billing/components/premium-trial";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import { NudgesService, NudgeType, PremiumUpsellService } from "@bitwarden/angular/vault";
import { DeactivatedOrg, NoResults, VaultOpen } from "@bitwarden/assets/svg";
import {
  AutoConfirmExtensionSetupDialogComponent,
  AutoConfirmState,
  AutomaticUserConfirmationService,
} from "@bitwarden/auto-confirm/angular";
import { InternalOrganizationServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { PremiumTrialStatus } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { EventCollectionService, EventType } from "@bitwarden/common/dirt/event-logs";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherId, CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { SearchService } from "@bitwarden/common/vault/abstractions/search.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { UnionOfValues } from "@bitwarden/common/vault/types/union-of-values";
import { skeletonLoadingDelay } from "@bitwarden/common/vault/utils/skeleton-loading.operator";
import {
  ButtonModule,
  DialogService,
  StatusLockupComponent,
  ScrollLayoutService,
  SvgComponent,
  ToastService,
  TypographyModule,
  CalloutModule,
} from "@bitwarden/components";
import {
  ALL_ITEMS_SCOPE,
  DecryptionFailureDialogComponent,
  DefaultVaultItemsTransferService,
  NewExperienceDialogResult,
  NewExperienceDialogService,
  offersVaultChoice,
  resolveVaultScope,
  routeVaultScope,
  scopedCollectionSegment,
  type VaultScope,
  VaultItemsTransferService,
  VaultNavService,
  VaultOrganizationUserNotificationsComponent,
  VAULT_RENDERED_MARK,
} from "@bitwarden/vault";

import { CurrentAccountComponent } from "../../../../auth/popup/account-switching/current-account.component";
import { PremiumTrialBerryAnchorComponent } from "../../../../billing/popup/premium-trial/premium-trial-berry-anchor.component";
import { PremiumTrialChipPopoverComponent } from "../../../../billing/popup/premium-trial/premium-trial-chip-popover.component";
import { PremiumTrialTourComponent } from "../../../../billing/popup/premium-trial/premium-trial-tour.component";
import { PremiumTrialTourService } from "../../../../billing/popup/premium-trial/premium-trial-tour.service";
import { PremiumTrialWelcomeResult } from "../../../../billing/popup/premium-trial/premium-trial-welcome-dialog.component";
import { PremiumTrialWelcomeService } from "../../../../billing/popup/premium-trial/premium-trial-welcome.service";
import { PopOutComponent } from "../../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../platform/popup/layout/popup-page.component";
import { ImportConfirmationPopupService } from "../../../../tools/popup/settings/import/import-confirmation-popup.service";
import { ImportUpgradeNavigationService } from "../../../../tools/popup/settings/import/import-upgrade-navigation.service";
import { IntroCarouselService } from "../../services/intro-carousel.service";
import { VaultPopupItemsService } from "../../services/vault-popup-items.service";
import { VaultPopupListFiltersService } from "../../services/vault-popup-list-filters.service";
import { VaultPopupListTableFiltersService } from "../../services/vault-popup-list-table-filters.service";
import { VaultPopupListTableService } from "../../services/vault-popup-list-table.service";
import { VaultPopupLoadingService } from "../../services/vault-popup-loading.service";
import { VaultPopupScrollPositionService } from "../../services/vault-popup-scroll-position.service";
import { VaultPopupTourService } from "../../services/vault-popup-tour.service";
import { AtRiskPasswordCalloutComponent } from "../at-risk-callout/at-risk-password-callout.component";
import { VaultFadeInOutComponent } from "../vault-fade-in-out/vault-fade-in-out.component";
import { VaultFadeInOutSkeletonComponent } from "../vault-fade-in-out-skeleton/vault-fade-in-out-skeleton.component";
import { VaultLoadingSkeletonComponent } from "../vault-loading-skeleton/vault-loading-skeleton.component";

import { BlockedInjectionBanner } from "./blocked-injection-banner/blocked-injection-banner.component";
import { FillAssistActiveBannerComponent } from "./fill-assist-active-banner/fill-assist-active-banner.component";
import {
  NewItemDropdownComponent,
  NewItemInitialValues,
} from "./new-item-dropdown/new-item-dropdown.component";
import { AppVaultFabComponent } from "./vault-fab/vault-fab.component";
import { VaultHeaderComponent } from "./vault-header/vault-header.component";
import { VaultPopupListTableComponent } from "./vault-popup-list-table/vault-popup-list-table.component";
import { VaultSwitcherComponent } from "./vault-switcher/vault-switcher.component";

import { AutofillVaultListItemsComponent, VaultListItemsContainerComponent } from ".";

const VaultState = {
  Empty: 0,
  NoResults: 1,
  DeactivatedOrg: 2,
} as const;

type VaultState = UnionOfValues<typeof VaultState>;

// Resolved against the popup document at the extension root, not this file.
const NEW_EXPERIENCE_LIGHT_IMG = "../../../../images/new-experience/new-experience.light.png";
const NEW_EXPERIENCE_DARK_IMG = "../../../../images/new-experience/new-experience.dark.png";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-vault",
  templateUrl: "vault.component.html",
  imports: [
    BlockedInjectionBanner,
    FillAssistActiveBannerComponent,
    PopupPageComponent,
    PopupHeaderComponent,
    PopOutComponent,
    PremiumTrialChipComponent,
    PremiumTrialBerryAnchorComponent,
    PremiumTrialChipPopoverComponent,
    PremiumTrialTourComponent,
    CurrentAccountComponent,
    StatusLockupComponent,
    JslibModule,
    CommonModule,
    AutofillVaultListItemsComponent,
    VaultListItemsContainerComponent,
    ButtonModule,
    NewItemDropdownComponent,
    AppVaultFabComponent,
    ScrollingModule,
    VaultHeaderComponent,
    AtRiskPasswordCalloutComponent,
    CalloutModule,
    RouterModule,
    SvgComponent,
    TypographyModule,
    VaultLoadingSkeletonComponent,
    VaultFadeInOutSkeletonComponent,
    VaultFadeInOutComponent,
    VaultOrganizationUserNotificationsComponent,
    VaultPopupListTableComponent,
    VaultSwitcherComponent,
  ],
  providers: [{ provide: VaultItemsTransferService, useClass: DefaultVaultItemsTransferService }],
})
export class VaultComponent implements OnInit, OnDestroy {
  NudgeType = NudgeType;
  cipherType = CipherType;
  private activeUserId$ = this.accountService.activeAccount$.pipe(getUserId);
  showEmptyVaultSpotlight$: Observable<boolean> = this.activeUserId$.pipe(
    switchMap((userId) =>
      this.nudgesService.showNudgeSpotlight$(NudgeType.EmptyVaultNudge, userId),
    ),
  );
  showHasItemsVaultSpotlight$: Observable<boolean> = this.activeUserId$.pipe(
    switchMap((userId) => this.nudgesService.showNudgeSpotlight$(NudgeType.HasVaultItems, userId)),
  );

  activeUserId: UserId | null = null;

  /**
   * Subject that indicates whether the vault is ready to render
   * and that all initialization tasks have been completed (ngOnInit).
   * @private
   */
  private readySubject = new BehaviorSubject(false);

  private readonly logService = inject(LogService);
  private readonly injector = inject(Injector);
  private vaultRenderedMarked = false;

  /**
   * Indicates whether the vault is loading and not yet ready to be displayed.
   * @protected
   */
  protected loading$ = combineLatest([
    this.vaultPopupLoadingService.loading$,
    this.readySubject.asObservable(),
  ]).pipe(
    map(([loading, ready]) => loading || !ready),
    distinctUntilChanged(),
    tap((loading) => {
      const key = loading ? "loadingVault" : "vaultLoaded";
      void this.liveAnnouncer.announce(this.i18nService.translate(key), "polite");
    }),
    tap((loading) => {
      // Only the first paint ends unlock/login perf traces. loading$ has several subscribers,
      // and background syncs flip it back to loading.
      if (loading || this.vaultRenderedMarked) {
        return;
      }

      this.vaultRenderedMarked = true;
      afterNextRender(() => this.logService.mark(VAULT_RENDERED_MARK), {
        injector: this.injector,
      });
    }),
  );

  protected readonly hasSearchText$ = this.vaultPopupItemsService.hasSearchText$;
  protected readonly numberOfAppliedFilters$ =
    this.vaultPopupListFiltersService.numberOfAppliedFilters$;

  protected filteredCiphers$ = this.vaultPopupItemsService.filteredCiphers$;
  protected favoriteCiphers$ = this.vaultPopupItemsService.favoriteCiphers$;
  protected allFilters$ = this.vaultPopupListFiltersService.allFilters$;
  private readonly vaultPopupListTableService = inject(VaultPopupListTableService);

  /**
   * The header's item count, off the list table's rows — `cipherCount$` counts the whole vault.
   */
  protected cipherCount$ = this.vaultPopupListTableService.itemCount$;

  protected showPremiumSpotlight$ = combineLatest([
    this.activeUserId$.pipe(
      switchMap((userId) =>
        this.nudgesService.showNudgeSpotlight$(NudgeType.PremiumUpgrade, userId),
      ),
    ),
    this.showHasItemsVaultSpotlight$,
  ]).pipe(
    map(([showPremiumNudge, showHasItemsNudge]) => {
      return showPremiumNudge && !showHasItemsNudge && this.premiumUpsellService.showUpsell();
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  showPremiumDialog() {
    PremiumUpgradeDialogComponent.open(this.dialogService);
  }

  /** When true, show skeleton loading state with debouncing to prevent flicker */
  protected showSkeletonsLoaders$ = combineLatest([
    this.loading$,
    this.searchService.isCipherSearching$,
    this.vaultItemsTransferService.transferInProgress$,
  ]).pipe(
    map(([loading, cipherSearching, transferInProgress]) => {
      return loading || cipherSearching || transferInProgress;
    }),
    distinctUntilChanged(),
    skeletonLoadingDelay(),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  protected newItemItemValues$: Observable<NewItemInitialValues> =
    this.vaultPopupListFiltersService.filters$.pipe(
      switchMap(async (filter) => {
        return {
          organizationId: (filter.organization?.id ||
            filter.collection?.organizationId) as OrganizationId,
          collectionId: filter.collection?.id as CollectionId,
          folderId: filter.folder?.id,
        } as NewItemInitialValues;
      }),
      shareReplay({ refCount: true, bufferSize: 1 }),
    );

  protected popupListFiltersValues = this.vaultPopupListTableFiltersService.cachedFilters;

  protected organizations$ = this.activeUserId$.pipe(
    switchMap((userId) => this.organizationService.memberOrganizations$(userId)),
  );
  protected collections$ = this.activeUserId$.pipe(
    switchMap((userId) => this.collectionService.decryptedCollections$(userId)),
  );

  /**
   * Whether a new cipher can be created in the currently selected organization.
   * `false` when the target organization is suspended, since items cannot be saved to it.
   */
  protected canCreateCipher$: Observable<boolean> =
    this.vaultPopupItemsService.showDeactivatedOrg$.pipe(map((isDeactivated) => !isDeactivated));

  /** Visual state of the vault */
  protected vaultState: VaultState | null = null;

  /**
   * When enabled, the popup renders `app-vault-popup-list-table`, which supplies its own search
   * toolbar and section grouping. The legacy header and grouped list stay in the template behind
   * the `@else` branches so the flag can be turned back off.
   */
  protected readonly vfo1Enabled = toSignal(
    inject(ConfigService).getFeatureFlag$(FeatureFlag.VFO1Foundation),
    { initialValue: false },
  );

  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly vaultNavService = inject(VaultNavService);
  private readonly newExperienceDialogService = inject(NewExperienceDialogService);
  private readonly premiumTrialWelcomeService = inject(PremiumTrialWelcomeService);
  private readonly premiumTrialTourService = inject(PremiumTrialTourService);

  /**
   * True once this open of the popup has shown whichever first-run prompt was due. The trial tour
   * waits for it, so a coach mark does not open underneath a prompt.
   */
  protected readonly firstRunPromptsOpened = signal(false);

  /** Set when the trial welcome is closed without a choice, which brings in the chip's popover. */
  protected readonly explorePremiumAnytime = signal(false);

  /** A user in a running reverse Premium trial gets the trial's own empty-vault prompt. */
  protected readonly inPremiumTrial = toSignal(
    this.activeUserId$.pipe(
      switchMap((userId) => this.billingAccountService.premiumTrial$(userId)),
      map((trial) => trial?.status === PremiumTrialStatus.Active),
    ),
    { initialValue: false },
  );
  private readonly vaultTourService = inject(VaultPopupTourService);

  /** The account's vaults; `undefined` until they load. */
  private readonly vaultNav = toSignal(
    this.activeUserId$.pipe(switchMap((userId) => this.vaultNavService.viewModel$(userId))),
  );

  /**
   * The vault the `:vaultId` segment narrows to. Route-derived rather than held in a service, so
   * the popup router cache restores it on reopen.
   */
  protected readonly vaultScope = toSignal(
    combineLatest([
      this.activatedRoute.paramMap,
      this.activatedRoute.data,
      this.activeUserId$.pipe(
        switchMap((userId) => this.vaultNavService.viewModel$(userId)),
        startWith(undefined),
      ),
    ]).pipe(map(([params, data, nav]) => resolveVaultScope(routeVaultScope(params, data), nav))),
    { initialValue: ALL_ITEMS_SCOPE as VaultScope | null },
  );

  protected readonly pageTitle = computed(() =>
    this.vfo1Enabled() && offersVaultChoice(this.vaultNav()) ? "" : this.i18nService.t("vault"),
  );

  /**
   * Pushes the scope to the root-provided list table service, which cannot see `:vaultId`.
   */
  private readonly publishScope = effect(() =>
    this.vaultPopupListTableService.setScope(this.vaultScope()),
  );

  /**
   * Tells the user once when their reverse Premium trial has ended. Subscribed here because this
   * screen is only shown to a signed-in user with an unlocked vault.
   */
  private readonly premiumTrialEndPrompt = inject(PremiumTrialEndPromptService)
    .promptWhenTrialEnds$.pipe(takeUntilDestroyed())
    .subscribe();

  protected vaultIcon = VaultOpen;
  protected deactivatedIcon = DeactivatedOrg;
  protected noResultsIcon = NoResults;

  protected VaultStateEnum = VaultState;

  constructor(
    private vaultPopupItemsService: VaultPopupItemsService,
    private vaultPopupListFiltersService: VaultPopupListFiltersService,
    private vaultPopupListTableFiltersService: VaultPopupListTableFiltersService,
    private vaultScrollPositionService: VaultPopupScrollPositionService,
    private vaultPopupLoadingService: VaultPopupLoadingService,
    private accountService: AccountService,
    private destroyRef: DestroyRef,
    private cipherService: CipherService,
    private dialogService: DialogService,
    private introCarouselService: IntroCarouselService,
    private nudgesService: NudgesService,
    private router: Router,
    private autoConfirmService: AutomaticUserConfirmationService,
    private toastService: ToastService,
    private billingAccountService: BillingAccountProfileStateService,
    private liveAnnouncer: LiveAnnouncer,
    private i18nService: I18nService,
    private configService: ConfigService,
    private searchService: SearchService,
    private vaultItemsTransferService: VaultItemsTransferService,
    private eventCollectionService: EventCollectionService,
    private organizationService: InternalOrganizationServiceAbstraction,
    private premiumUpsellService: PremiumUpsellService,
    private scrollLayoutService: ScrollLayoutService,
    private collectionService: CollectionService,
  ) {
    // Keyed by the route's own scope rather than `vaultScope`, which turns All items into My vault
    // once a personal-only account's vaults load, and so would save and restore under different
    // keys. The route observables replay synchronously, so this lands before the table restores.
    combineLatest([this.activatedRoute.paramMap, this.activatedRoute.data])
      .pipe(takeUntilDestroyed())
      .subscribe(([params, data]) => {
        const vaultId = params.get("vaultId");
        if (vaultId != null) {
          // Only a scoped route records the selection: the unscoped one is also where the vault is
          // opened from elsewhere, and choosing All items is recorded by the vault switcher.
          void this.vaultPopupListTableFiltersService.setCachedVaultScopeId(
            vaultId,
            scopedCollectionSegment(params, data),
          );
        }
        this.vaultPopupListTableFiltersService.setScope(routeVaultScope(params, data));
      });

    combineLatest([
      this.vaultPopupItemsService.emptyVault$,
      this.vaultPopupItemsService.noFilteredResults$,
      this.vaultPopupItemsService.showDeactivatedOrg$,
    ])
      .pipe(takeUntilDestroyed())
      .subscribe(([emptyVault, noResults, deactivatedOrg]) => {
        switch (true) {
          case emptyVault:
            this.vaultState = VaultState.Empty;
            break;
          case deactivatedOrg:
            // The deactivated org state takes precedence over the no results state
            this.vaultState = VaultState.DeactivatedOrg;
            break;
          case noResults:
            this.vaultState = VaultState.NoResults;
            break;
          default:
            this.vaultState = null;
        }
      });
  }

  private readonly importUpgradeNavigationService = inject(ImportUpgradeNavigationService);
  private readonly importConfirmationPopupService = inject(ImportConfirmationPopupService);

  /**
   * Follows the scroll region rather than latching it: the table claims it only once its rows
   * render, and `popup-page`'s region never scrolls.
   */
  private readonly _scrollPositionEffect = effect((onCleanup) => {
    const sub = combineLatest([
      this.scrollLayoutService.scrollableRef$,
      this.allFilters$,
      this.loading$,
    ])
      .pipe(
        filter(([ref, _filters, loading]) => !!ref?.nativeElement && !loading),
        map(([ref]) => ref!.nativeElement),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((scrollElement) => {
        this.vaultScrollPositionService.start(scrollElement);
      });

    onCleanup(() => sub.unsubscribe());
  });

  async ngOnInit() {
    this.activeUserId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));

    // Read before the call below marks it dismissed, so this reflects whether the user had already
    // been through onboarding when they opened the popup.
    const onboardingWelcomeDismissed = await firstValueFrom(
      this.introCarouselService.introCarouselState$,
    );

    await this.introCarouselService.setIntroCarouselDismissed();

    this.cipherService
      .failedToDecryptCiphers$(this.activeUserId)
      .pipe(
        map((ciphers) => (ciphers ? ciphers.filter((c) => !c.isDeleted) : [])),
        filter((ciphers) => ciphers.length > 0),
        take(1),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((ciphers) => {
        DecryptionFailureDialogComponent.open(this.dialogService, {
          cipherIds: ciphers.map((c) => c.id as CipherId),
        });
      });

    const autoConfirmState$ = this.autoConfirmService.configuration$(this.activeUserId);

    combineLatest([
      this.autoConfirmService.canManageAutoConfirm$(this.activeUserId),
      autoConfirmState$,
    ])
      .pipe(
        filter(([canManage, state]) => canManage && state.showBrowserNotification === undefined),
        take(1),
        switchMap(() => AutoConfirmExtensionSetupDialogComponent.open(this.dialogService).closed),
        withLatestFrom(
          autoConfirmState$,
          this.accountService.activeAccount$.pipe(getUserId),
          this.organizationService.organizations$(this.activeUserId),
        ),
        switchMap(async ([result, state, userId, organizations]) => {
          const newState: AutoConfirmState = {
            ...state,
            enabled: result ?? false,
            showBrowserNotification: !result,
          };

          if (result) {
            this.toastService.showToast({
              message: this.i18nService.t("autoConfirmEnabled"),
              variant: "success",
            });

            // Auto-confirm users can only belong to one organization
            const organization = organizations[0];
            if (organization?.id) {
              await this.eventCollectionService.collect(
                EventType.Organization_AutoConfirmEnabled_Admin,
                undefined,
                true,
                organization.id,
              );
            }
          }

          await this.autoConfirmService.upsert(userId, newState);

          if (result) {
            await this.autoConfirmService.bulkAutoConfirmPendingUsers(userId);
          }
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
    await this.vaultItemsTransferService.enforceOrganizationDataOwnership(this.activeUserId);

    this.readySubject.next(true);

    // The next open gets the new experience prompt: it must not open over the import result.
    const showedImportResult = await this.importConfirmationPopupService.conditionallyOpen(
      this.activeUserId,
    );
    if (showedImportResult) {
      // The tour of the trial's top features begins when an import succeeds.
      await this.premiumTrialTourService.start(this.activeUserId);
    } else {
      // One prompt for each open of the popup: the trial welcome is not followed by another.
      const showedTrialWelcome = await this.openPremiumTrialWelcome(this.activeUserId);
      if (!showedTrialWelcome) {
        await this.openNewExperienceDialog(this.activeUserId, onboardingWelcomeDismissed);
      }
    }
    this.firstRunPromptsOpened.set(true);
  }

  /**
   * Welcomes a new user who was given a reverse Premium trial, once, and takes them to the way of
   * adding items they chose.
   *
   * @returns whether the welcome was shown.
   */
  private async openPremiumTrialWelcome(userId: UserId): Promise<boolean> {
    const result = await this.premiumTrialWelcomeService.conditionallyOpen(userId);
    if (result === undefined) {
      return false;
    }

    if (result === PremiumTrialWelcomeResult.ImportItems) {
      await this.navigateToImport();
    } else if (result === PremiumTrialWelcomeResult.AddItem) {
      await this.router.navigate(["/add-cipher"], {
        queryParams: { type: CipherType.Login.toString() },
      });
    } else {
      // Closed without choosing: point out where the trial can be found again.
      this.explorePremiumAnytime.set(true);
    }
    return true;
  }

  /**
   * Opens the new experience dialog once, for accounts that predate the GA release, and tours the
   * redesigned vault when the user chooses to explore it.
   *
   * Gated on the intro carousel — the extension's onboarding welcome — so a user who has not yet
   * been introduced to the product is not told what changed about it. The remaining rules are
   * shared with web and desktop, and live in {@link NewExperienceDialogService}.
   */
  private async openNewExperienceDialog(userId: UserId, onboardingWelcomeDismissed: boolean) {
    if (!onboardingWelcomeDismissed) {
      return;
    }

    const result = await this.newExperienceDialogService.conditionallyOpen(userId, {
      lightImgSrc: NEW_EXPERIENCE_LIGHT_IMG,
      darkImgSrc: NEW_EXPERIENCE_DARK_IMG,
    });
    if (result !== NewExperienceDialogResult.Explore) {
      return;
    }

    await this.vaultTourService.start(userId);
  }

  ngOnDestroy() {
    this.vaultScrollPositionService.stop();
  }

  async navigateToImport() {
    if (await this.configService.getFeatureFlag(FeatureFlag.ImportUpgrade)) {
      await this.importUpgradeNavigationService.openImportSourceSelectTab();
      return;
    }

    await this.router.navigate(["/import"]);
  }

  async dismissVaultNudgeSpotlight(type: NudgeType) {
    await this.nudgesService.dismissNudge(type, this.activeUserId as UserId);
  }

  protected readonly FeatureFlag = FeatureFlag;
}
