import { ChangeDetectionStrategy, Component, inject, input, NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { ActivatedRoute, convertToParamMap, ParamMap, Router } from "@angular/router";
import { RouterTestingModule } from "@angular/router/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Observable, of } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { PremiumUpgradeDialogComponent } from "@bitwarden/angular/billing/components";
import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { NudgeType, NudgesService, PremiumUpsellService } from "@bitwarden/angular/vault";
import {
  AutoConfirmExtensionSetupDialogComponent,
  AutomaticUserConfirmationService,
} from "@bitwarden/auto-confirm/angular";
import { CurrentAccountComponent } from "@bitwarden/browser/auth/popup/account-switching/current-account.component";
import { FillAssistDefaultOnDialogService } from "@bitwarden/browser/autofill/popup/settings/fill-assist-default-on-dialog/fill-assist-default-on-dialog.service";
import AutofillService from "@bitwarden/browser/autofill/services/autofill.service";
import { PremiumTrialChipComponent } from "@bitwarden/browser/billing/popup/premium-trial/premium-trial-chip.component";
import { PopOutComponent } from "@bitwarden/browser/platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "@bitwarden/browser/platform/popup/layout/popup-header.component";
import { PopupRouterCacheService } from "@bitwarden/browser/platform/popup/view-cache/popup-router-cache.service";
import { InternalOrganizationServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { EventCollectionService } from "@bitwarden/common/dirt/event-logs";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ServerSettings } from "@bitwarden/common/platform/models/domain/server-settings";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { SearchService } from "@bitwarden/common/vault/abstractions/search.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { TaskService } from "@bitwarden/common/vault/tasks";
import { DialogService } from "@bitwarden/components";
import { StateProvider } from "@bitwarden/state";
import {
  ALL_ITEMS_SCOPE,
  DecryptionFailureDialogComponent,
  DefaultVaultItemsTransferService,
  NewExperienceDialogComponent,
  NewExperienceDialogResult,
  VaultCopyButtonsService,
  VaultItemsTransferService,
  VaultNavService,
  VaultOrganizationUserNotificationsComponent,
  VaultScopeType,
  Vfo1TourCalloutService,
} from "@bitwarden/vault";

import { PremiumTrialChipPopoverComponent } from "../../../../billing/popup/premium-trial/premium-trial-chip-popover.component";
import { PremiumTrialFirstRunService } from "../../../../billing/popup/premium-trial/premium-trial-first-run.service";
import { PremiumTrialTourComponent } from "../../../../billing/popup/premium-trial/premium-trial-tour.component";
import { PremiumTrialWelcomeResult } from "../../../../billing/popup/premium-trial/premium-trial-welcome-dialog.component";
import { PremiumTrialWelcomeService } from "../../../../billing/popup/premium-trial/premium-trial-welcome.service";
import { BrowserApi } from "../../../../platform/browser/browser-api";
import BrowserPopupUtils from "../../../../platform/browser/browser-popup-utils";
import { ImportConfirmationPopupService } from "../../../../tools/popup/settings/import/import-confirmation-popup.service";
import { ImportUpgradeNavigationService } from "../../../../tools/popup/settings/import/import-upgrade-navigation.service";
import { IntroCarouselService } from "../../services/intro-carousel.service";
import { VaultPopupAutofillService } from "../../services/vault-popup-autofill.service";
import { VaultPopupItemsService } from "../../services/vault-popup-items.service";
import { VaultPopupListTableFiltersService } from "../../services/vault-popup-list-table-filters.service";
import { VaultPopupListTableService } from "../../services/vault-popup-list-table.service";
import { VaultPopupLoadingService } from "../../services/vault-popup-loading.service";
import { VaultPopupScrollPositionService } from "../../services/vault-popup-scroll-position.service";
import { VaultPopupTourService } from "../../services/vault-popup-tour.service";
import { AtRiskPasswordCalloutComponent } from "../at-risk-callout/at-risk-password-callout.component";

import { BlockedInjectionBanner } from "./blocked-injection-banner/blocked-injection-banner.component";
import { FillAssistActiveBannerComponent } from "./fill-assist-active-banner/fill-assist-active-banner.component";
import { AppVaultFabComponent } from "./vault-fab/vault-fab.component";
import { VaultPopupListTableComponent } from "./vault-popup-list-table/vault-popup-list-table.component";
import { VaultSwitcherComponent } from "./vault-switcher/vault-switcher.component";
import { VaultComponent } from "./vault.component";

@Component({
  selector: "popup-header",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PopupHeaderStubComponent {
  readonly pageTitle = input("");
}

@Component({
  selector: "app-vault-switcher",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VaultSwitcherStubComponent {
  readonly scope = input<unknown>(null);
}

@Component({
  selector: "app-current-account",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class CurrentAccountStubComponent {}

@Component({
  selector: "app-pop-out",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class PopOutStubComponent {}

@Component({
  selector: "app-premium-trial-chip",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class PremiumTrialChipStubComponent {}

@Component({
  selector: "app-premium-trial-tour",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class PremiumTrialTourStubComponent {}

@Component({
  selector: "app-premium-trial-chip-popover",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class PremiumTrialChipPopoverStubComponent {
  readonly show = input(false);
}

@Component({
  selector: "blocked-injection-banner",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class BlockedInjectionBannerStubComponent {}

@Component({
  selector: "fill-assist-active-banner",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class FillAssistActiveBannerStubComponent {}

@Component({
  selector: "vault-at-risk-password-callout",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class VaultAtRiskCalloutStubComponent {}

@Component({
  selector: "vault-organization-user-notifications",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class VaultOrganizationUserNotificationsStubComponent {}

@Component({
  selector: "app-vault-popup-list-table",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class VaultPopupListTableStubComponent {
  /** Declares `scope` so the page's binding resolves with the real table removed. */
  readonly scope = input<unknown>(null);

  /** Restores from a field initializer, as the real table does, so the page's scope must be set first. */
  protected readonly restored = inject(VaultPopupListTableFiltersService).restoreFilters$();
}

const mockDialogRef = {
  close: jest.fn(),
  afterClosed: jest.fn().mockReturnValue(of(undefined)),
  closed: of(undefined),
} as unknown as import("@bitwarden/components").DialogRef<any, any>;

jest
  .spyOn(PremiumUpgradeDialogComponent, "open")
  .mockImplementation((_: DialogService) => mockDialogRef as any);

jest
  .spyOn(DecryptionFailureDialogComponent, "open")
  .mockImplementation((_: DialogService, _params: any) => mockDialogRef as any);

const autoConfirmDialogSpy = jest
  .spyOn(AutoConfirmExtensionSetupDialogComponent, "open")
  .mockImplementation((_: DialogService) => mockDialogRef as any);

const newExperienceDialogSpy = jest
  .spyOn(NewExperienceDialogComponent, "open")
  .mockResolvedValue(NewExperienceDialogResult.Dismissed);

jest.spyOn(BrowserApi, "isPopupOpen").mockResolvedValue(false);
jest.spyOn(BrowserPopupUtils, "openCurrentPagePopout").mockResolvedValue();

describe("VaultComponent", () => {
  let component: VaultComponent;
  let defaultFixture: ComponentFixture<VaultComponent>;

  interface FakeAccount {
    id: string;
  }

  function queryAllSpotlights(fixture: any): HTMLElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll("bit-callout")) as HTMLElement[];
  }

  const itemsSvc: any = {
    emptyVault$: new BehaviorSubject<boolean>(false),
  } as Partial<VaultPopupItemsService>;

  /** Rows as the list table service builds them; the header counts the `allItems` section. */
  const itemCount$ = new BehaviorSubject<number>(0);
  /** Whether the vault in view is suspended, which gates the FAB. */
  const suspendedVault$ = new BehaviorSubject<boolean>(false);
  const listTableSvc = { setScope: jest.fn(), itemCount$, suspendedVault$ };

  /** The chip filter cache, which the page points at the route's vault. */
  const listTableFiltersSvc = {
    cachedFilters: jest.fn().mockReturnValue({}),
    restoreFilters$: jest.fn().mockReturnValue(of({})),
    setScope: jest.fn(),
    setCachedVaultScopeId: jest.fn(),
  };

  const routeParams$ = new BehaviorSubject<ParamMap>(convertToParamMap({}));

  /** The account's vaults, as the header reads them to decide whether to show a page title. */
  const vaultNav$ = new BehaviorSubject<any>({ vaults: [], organizationDataOwnership: false });

  const loadingSvc: any = {
    loading$: new BehaviorSubject<boolean>(false),
  };

  const activeAccount$ = new BehaviorSubject<FakeAccount | null>({ id: "user-1" });

  const cipherSvc = {
    failedToDecryptCiphers$: jest.fn().mockReturnValue(of([])),
    ciphers$: jest.fn().mockReturnValue(of({})),
  } as Partial<CipherService>;

  const nudgesSvc = {
    showNudgeSpotlight$: jest.fn().mockImplementation((_type: NudgeType) => of(false)),
    dismissNudge: jest.fn().mockResolvedValue(undefined),
  };

  const dialogSvc = {
    openSimpleDialog: jest.fn().mockResolvedValue(false),
  } as Partial<DialogService>;

  const vaultTourSvc = mock<VaultPopupTourService>();

  const introCarouselState$ = new BehaviorSubject<boolean>(true);

  const introSvc = {
    introCarouselState$,
    setIntroCarouselDismissed: jest.fn().mockResolvedValue(undefined),
  } as Partial<IntroCarouselService>;

  const scrollSvc = {
    start: jest.fn(),
    stop: jest.fn(),
  } as Partial<VaultPopupScrollPositionService>;

  const vaultItemsTransferSvc = {
    transferInProgress$: new BehaviorSubject<boolean>(false),
    enforceOrganizationDataOwnership: jest.fn().mockResolvedValue(undefined),
  } as Partial<VaultItemsTransferService>;

  const fillAssistDefaultOnDialogSvc = {
    conditionallyOpen$: jest.fn().mockReturnValue(of(undefined)),
  } as Partial<FillAssistDefaultOnDialogService>;

  function getObs<T = unknown>(cmp: any, key: string): Observable<T> {
    return cmp[key] as Observable<T>;
  }

  const hasPremiumFromAnySource$ = new BehaviorSubject<boolean>(false);

  const billingSvc = {
    hasPremiumFromAnySource$: (_: string) => hasPremiumFromAnySource$,
  };

  const serverSettings$ = new BehaviorSubject<ServerSettings>(new ServerSettings());

  /** Reports `vfo1-foundation` on, as it is in production. */
  const defaultGetFeatureFlag$ = (flag: string) => of(flag === FeatureFlag.VFO1Foundation);

  const configSvc = {
    getFeatureFlag$: jest.fn().mockImplementation(defaultGetFeatureFlag$),
    getFeatureFlag: jest.fn().mockResolvedValue(false),
    serverSettings$,
  };

  const importUpgradeNavigationSvc = mock<ImportUpgradeNavigationService>();
  const importConfirmationPopupSvc = mock<ImportConfirmationPopupService>();
  const premiumTrialWelcomeSvc = mock<PremiumTrialWelcomeService>();
  const premiumTrialFirstRunSvc = mock<PremiumTrialFirstRunService>();

  const premiumUpsellSvc = {
    showUpsell: jest.fn().mockReturnValue(false),
  };

  const autoConfirmSvc = {
    configuration$: jest.fn().mockReturnValue(of({})),
    canManageAutoConfirm$: jest.fn().mockReturnValue(of(false)),
    upsert: jest.fn().mockResolvedValue(undefined),
    autoConfirmUser: jest.fn().mockResolvedValue(undefined),
    bulkAutoConfirmPendingUsers: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    // No import result is pending unless a test says so.
    importConfirmationPopupSvc.conditionallyOpen.mockReset();
    importConfirmationPopupSvc.conditionallyOpen.mockResolvedValue(false);
    premiumTrialWelcomeSvc.conditionallyOpen.mockReset();
    premiumTrialWelcomeSvc.conditionallyOpen.mockResolvedValue(null);
    premiumTrialFirstRunSvc.promptsOpened.mockReset();
    premiumTrialFirstRunSvc.promptsOpened.mockResolvedValue();
    premiumUpsellSvc.showUpsell.mockReturnValue(false);
    configSvc.getFeatureFlag$.mockImplementation(defaultGetFeatureFlag$);
    suspendedVault$.next(false);
    routeParams$.next(convertToParamMap({}));
    vaultNav$.next({ vaults: [], organizationDataOwnership: false });
    await TestBed.configureTestingModule({
      imports: [VaultComponent, RouterTestingModule],
      providers: [
        provideNoopAnimations(),
        // Opens a dialog when a reverse Premium trial ends; not under test here.
        {
          provide: PremiumTrialEndPromptService,
          useValue: { chipVisible$: () => of(false) },
        },
        { provide: VaultPopupItemsService, useValue: itemsSvc },
        {
          // Read by the vault switcher; empty organizations keep it hidden by default.
          provide: VaultPopupListTableFiltersService,
          useValue: { organizations$: new BehaviorSubject<any[]>([]) },
        },
        {
          // The page pushes its resolved scope here; the service narrows the rows with it.
          provide: VaultPopupListTableService,
          useValue: listTableSvc,
        },
        {
          provide: VaultNavService,
          useValue: {
            viewModel$: () => vaultNav$,
          },
        },
        { provide: VaultPopupLoadingService, useValue: loadingSvc },
        { provide: VaultPopupScrollPositionService, useValue: scrollSvc },
        {
          provide: AccountService,
          useValue: { activeAccount$ },
        },
        { provide: CipherService, useValue: cipherSvc },
        { provide: DialogService, useValue: dialogSvc },
        { provide: IntroCarouselService, useValue: introSvc },
        { provide: NudgesService, useValue: nudgesSvc },
        {
          provide: VaultCopyButtonsService,
          useValue: { showQuickCopyActions$: new BehaviorSubject<boolean>(false) },
        },
        {
          provide: BillingAccountProfileStateService,
          useValue: billingSvc,
        },
        {
          provide: I18nService,
          useValue: { translate: (key: string) => key, t: (key: string) => key },
        },
        { provide: PopupRouterCacheService, useValue: mock<PopupRouterCacheService>() },
        { provide: Vfo1TourCalloutService, useValue: mock<Vfo1TourCalloutService>() },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: RestrictedItemTypesService, useValue: { restricted$: new BehaviorSubject([]) } },
        { provide: VaultPopupListTableFiltersService, useValue: listTableFiltersSvc },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: AvatarService, useValue: mock<AvatarService>() },
        { provide: ActivatedRoute, useValue: { paramMap: routeParams$, data: of({}) } },
        { provide: AuthService, useValue: mock<AuthService>() },
        { provide: AutofillService, useValue: mock<AutofillService>() },
        {
          provide: VaultPopupAutofillService,
          useValue: mock<VaultPopupAutofillService>(),
        },
        { provide: TaskService, useValue: mock<TaskService>() },
        { provide: StateProvider, useValue: mock<StateProvider>() },
        { provide: VaultPopupTourService, useValue: vaultTourSvc },
        {
          provide: ConfigService,
          useValue: configSvc,
        },
        {
          provide: ImportUpgradeNavigationService,
          useValue: importUpgradeNavigationSvc,
        },
        {
          provide: ImportConfirmationPopupService,
          useValue: importConfirmationPopupSvc,
        },
        { provide: PremiumTrialWelcomeService, useValue: premiumTrialWelcomeSvc },
        {
          provide: SearchService,
          useValue: { isCipherSearching$: of(false) },
        },
        {
          provide: AutomaticUserConfirmationService,
          useValue: autoConfirmSvc,
        },
        { provide: EventCollectionService, useValue: mock<EventCollectionService>() },
        {
          provide: InternalOrganizationServiceAbstraction,
          useValue: {
            organizations$: jest.fn().mockReturnValue(of([])),
            memberOrganizations$: jest.fn().mockReturnValue(of([])),
          },
        },
        { provide: PremiumUpsellService, useValue: premiumUpsellSvc },
        {
          provide: CollectionService,
          useValue: { decryptedCollections$: jest.fn().mockReturnValue(of([])) },
        },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    TestBed.overrideComponent(VaultComponent, {
      remove: {
        imports: [
          PopupHeaderComponent,
          CurrentAccountComponent,
          PopOutComponent,
          PremiumTrialChipComponent,
          PremiumTrialTourComponent,
          PremiumTrialChipPopoverComponent,
          BlockedInjectionBanner,
          FillAssistActiveBannerComponent,
          AtRiskPasswordCalloutComponent,
          VaultOrganizationUserNotificationsComponent,
          VaultPopupListTableComponent,
          VaultSwitcherComponent,
        ],
        providers: [
          { provide: VaultItemsTransferService, useValue: DefaultVaultItemsTransferService },
          FillAssistDefaultOnDialogService,
          PremiumTrialFirstRunService,
        ],
      },
      add: {
        imports: [
          PopupHeaderStubComponent,
          CurrentAccountStubComponent,
          PopOutStubComponent,
          PremiumTrialChipStubComponent,
          PremiumTrialTourStubComponent,
          PremiumTrialChipPopoverStubComponent,
          BlockedInjectionBannerStubComponent,
          FillAssistActiveBannerStubComponent,
          VaultAtRiskCalloutStubComponent,
          VaultOrganizationUserNotificationsStubComponent,
          VaultPopupListTableStubComponent,
          VaultSwitcherStubComponent,
        ],
        providers: [
          { provide: VaultItemsTransferService, useValue: vaultItemsTransferSvc },
          { provide: FillAssistDefaultOnDialogService, useValue: fillAssistDefaultOnDialogSvc },
          { provide: PremiumTrialFirstRunService, useValue: premiumTrialFirstRunSvc },
        ],
      },
    });

    defaultFixture = TestBed.createComponent(VaultComponent);
    component = defaultFixture.componentInstance;
  });

  describe("emptyVault", () => {
    it("is false when the vault has items", fakeAsync(() => {
      (itemsSvc.emptyVault$ as BehaviorSubject<boolean>).next(false);
      tick();

      expect(component["emptyVault"]()).toBe(false);
    }));

    it("is true when the vault is empty", fakeAsync(() => {
      (itemsSvc.emptyVault$ as BehaviorSubject<boolean>).next(true);
      tick();

      expect(component["emptyVault"]()).toBe(true);
    }));
  });

  it("loading$ is true while the vault loads or initializes; false when both are done", () => {
    const vaultLoading$ = loadingSvc.loading$ as unknown as BehaviorSubject<boolean>;
    const readySubject$ = component["readySubject"] as unknown as BehaviorSubject<boolean>;

    const values: boolean[] = [];
    // `loadingSvc.loading$` is shared by every test in this file, so this subscription has to be
    // torn down explicitly — it isn't owned by a fixture, and a leaked one keeps announcing
    // through a `LiveAnnouncer` that TestBed has already destroyed.
    const sub = getObs<boolean>(component, "loading$").subscribe((v) => values.push(!!v));

    vaultLoading$.next(true);

    vaultLoading$.next(false);

    readySubject$.next(true);

    expect(values[values.length - 1]).toBe(false);

    sub.unsubscribe();
  });

  it("marks the vault rendered only once, on the first render", fakeAsync(() => {
    const vaultLoading$ = loadingSvc.loading$ as unknown as BehaviorSubject<boolean>;
    const readySubject$ = component["readySubject"] as unknown as BehaviorSubject<boolean>;
    const logService = TestBed.inject(LogService) as MockProxy<LogService>;
    logService.mark.mockClear();

    // loading$ has several subscribers, and background syncs flip it back to loading
    const subs = [
      getObs<boolean>(component, "loading$").subscribe(),
      getObs<boolean>(component, "loading$").subscribe(),
    ];
    readySubject$.next(true);
    vaultLoading$.next(false);
    defaultFixture.detectChanges();

    vaultLoading$.next(true);
    vaultLoading$.next(false);
    defaultFixture.detectChanges();
    flush();

    expect(logService.mark).toHaveBeenCalledTimes(1);
    expect(logService.mark).toHaveBeenCalledWith("Vault rendered");

    subs.forEach((sub) => sub.unsubscribe());
  }));

  it("passes popup-page scroll region element to scroll position service", fakeAsync(() => {
    const fixture = TestBed.createComponent(VaultComponent);
    const component = fixture.componentInstance;

    const readySubject$ = component["readySubject"] as unknown as BehaviorSubject<boolean>;
    const vaultLoading$ = loadingSvc.loading$ as unknown as BehaviorSubject<boolean>;

    fixture.detectChanges();
    tick();

    const scrollRegion = fixture.nativeElement.querySelector(
      '[data-testid="popup-layout-scroll-region"]',
    ) as HTMLElement;

    // Unblock loading
    vaultLoading$.next(false);
    readySubject$.next(true);
    tick();

    expect(scrollSvc.start).toHaveBeenCalledWith(scrollRegion);
  }));

  describe("presentation", () => {
    /**
     * Creates the page in the populated, settled state. The shared `beforeEach`'s fixture is torn
     * down first so its subscriptions don't react to state pushed for this test.
     */
    function createSettled() {
      defaultFixture.destroy();

      itemsSvc.emptyVault$.next(false);
      loadingSvc.loading$.next(false);

      const fixture = TestBed.createComponent(VaultComponent);

      // Unblock loading
      fixture.componentInstance["readySubject"].next(true);

      tick();
      fixture.detectChanges();

      return fixture;
    }

    it("shows the list table's item count in the header", fakeAsync(() => {
      const fixture = createSettled();

      itemCount$.next(10);

      let count: number | undefined;
      fixture.componentInstance["cipherCount$"].subscribe((c: number) => (count = c));
      expect(count).toBe(10);

      flush();
      fixture.destroy();
    }));

    /** The count tracks the rows, so narrowing to a vault moves it too. */
    it("tracks the count as the rows narrow", fakeAsync(() => {
      const fixture = createSettled();

      const seen: number[] = [];
      fixture.componentInstance["cipherCount$"].subscribe((c: number) => seen.push(c));

      itemCount$.next(10);
      itemCount$.next(3);

      expect(seen.slice(-2)).toEqual([10, 3]);

      flush();
      fixture.destroy();
    }));

    /**
     * The switcher names the page only when it renders, so a one-vault account keeps the title.
     */
    describe("page title", () => {
      const title = (fixture: ComponentFixture<VaultComponent>) =>
        fixture.debugElement.query(By.css("popup-header")).componentInstance.pageTitle();

      it("drops the title when the switcher names the page", fakeAsync(() => {
        vaultNav$.next({
          vaults: [{ id: "user-1" }, { id: "org-1" }],
          organizationDataOwnership: false,
        });

        const fixture = createSettled();

        expect(title(fixture)).toBe("");

        flush();
        fixture.destroy();
      }));

      it("keeps the title when there is only one vault to switch between", fakeAsync(() => {
        vaultNav$.next({ vaults: [{ id: "user-1" }], organizationDataOwnership: false });

        const fixture = createSettled();

        expect(title(fixture)).toBe("vault");

        flush();
        fixture.destroy();
      }));

      /** The organization and its "My items" are two destinations, so the switcher renders. */
      it("drops the title for a lone organization with My items", fakeAsync(() => {
        vaultNav$.next({
          vaults: [{ id: "org-1", defaultUserCollectionId: "my-items-1" }],
          organizationDataOwnership: true,
        });

        const fixture = createSettled();

        expect(title(fixture)).toBe("");

        flush();
        fixture.destroy();
      }));
    });

    it("publishes the route's vault scope to the list table service", fakeAsync(() => {
      const fixture = createSettled();

      expect(listTableSvc.setScope).toHaveBeenCalledWith(
        expect.objectContaining({ type: "allItems" }),
      );

      flush();
      fixture.destroy();
    }));

    /** Each vault keeps its own chips, so the cache must be pointed at it before the table restores. */
    describe("chip filter scope", () => {
      const ORG_ID = "11111111-1111-4111-8111-111111111111";

      /** Routes the page fresh, without the shared fixture also reacting to the new params. */
      function createOnRoute(params: Record<string, string>) {
        defaultFixture.destroy();
        routeParams$.next(convertToParamMap(params));
        listTableFiltersSvc.setScope.mockClear();
        listTableFiltersSvc.restoreFilters$.mockClear();

        return createSettled();
      }

      it("is set from the route before the table restores its chips", fakeAsync(() => {
        const fixture = createOnRoute({ vaultId: ORG_ID });

        expect(listTableFiltersSvc.setScope).toHaveBeenCalledWith({
          type: VaultScopeType.Organization,
          organizationId: ORG_ID,
        });
        expect(listTableFiltersSvc.restoreFilters$).toHaveBeenCalledTimes(1);
        expect(listTableFiltersSvc.setScope.mock.invocationCallOrder[0]).toBeLessThan(
          listTableFiltersSvc.restoreFilters$.mock.invocationCallOrder[0],
        );

        flush();
        fixture.destroy();
      }));

      it("is All items on the unscoped route", fakeAsync(() => {
        const fixture = createOnRoute({});

        expect(listTableFiltersSvc.setScope).toHaveBeenCalledWith(ALL_ITEMS_SCOPE);

        flush();
        fixture.destroy();
      }));

      /**
       * A personal-only account resolves All items to My vault once its vaults load; keying by that
       * would save under one key and restore from the other on the next open.
       */
      it("keys by the route rather than the resolved scope", fakeAsync(() => {
        vaultNav$.next({ vaults: [{ id: "user-1" }], organizationDataOwnership: false });

        const fixture = createOnRoute({});

        // The rows narrow to the resolved scope, while the chips stay keyed by the route.
        expect(listTableSvc.setScope).toHaveBeenLastCalledWith({ type: VaultScopeType.MyVault });
        expect(listTableFiltersSvc.setScope).toHaveBeenCalledTimes(1);
        expect(listTableFiltersSvc.setScope).toHaveBeenCalledWith(ALL_ITEMS_SCOPE);

        flush();
        fixture.destroy();
      }));
    });

    it("renders the table", fakeAsync(() => {
      const fixture = createSettled();

      expect(fixture.nativeElement.querySelector("app-vault-popup-list-table")).toBeTruthy();

      flush();
    }));

    // The table owns the whole-account-empty case via its own empty state.
    it("keeps the table mounted when the vault is empty", fakeAsync(() => {
      const fixture = createSettled();

      itemsSvc.emptyVault$.next(true);
      tick();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector("app-vault-popup-list-table")).toBeTruthy();

      flush();
    }));

    // The table renders the deactivated notice itself; the page only stays out of its way.
    it("keeps the table mounted in the deactivated-org state", fakeAsync(() => {
      const fixture = createSettled();

      suspendedVault$.next(true);
      tick();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector("app-vault-popup-list-table")).toBeTruthy();

      flush();
    }));

    it("offers the new item button when the vault in view can take items", fakeAsync(() => {
      const fixture = createSettled();

      expect(fixture.nativeElement.querySelector("app-vault-fab")).toBeTruthy();

      flush();
    }));

    // Items cannot be saved to a suspended organization.
    it("hides the new item button when the vault in view is suspended", fakeAsync(() => {
      const fixture = createSettled();

      suspendedVault$.next(true);
      tick();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector("app-vault-fab")).toBeNull();

      flush();
    }));

    /** Puts the vault into its loading state and waits out the skeleton's show delay. */
    function enterLoading(fixture: ComponentFixture<VaultComponent>) {
      (loadingSvc.loading$ as BehaviorSubject<boolean>).next(true);
      // `skeletonLoadingDelay` holds the skeleton back for 1s before showing it.
      tick(1500);
      fixture.detectChanges();
    }

    it("leaves the loading skeleton to the table", fakeAsync(() => {
      const fixture = createSettled();

      enterLoading(fixture);

      expect(fixture.nativeElement.querySelector("vault-loading-skeleton")).toBeNull();

      (loadingSvc.loading$ as BehaviorSubject<boolean>).next(false);
      flush();
    }));
  });

  it("showPremiumDialog opens PremiumUpgradeDialogComponent", () => {
    component["showPremiumDialog"]();
    expect(PremiumUpgradeDialogComponent.open).toHaveBeenCalledTimes(1);
  });

  it("navigateToImport navigates to import route", fakeAsync(async () => {
    configSvc.getFeatureFlag.mockResolvedValue(false);
    const ngRouter = TestBed.inject(Router);
    jest.spyOn(ngRouter, "navigate").mockResolvedValue(true as any);

    await component["navigateToImport"]();

    expect(ngRouter.navigate).toHaveBeenCalledWith(["/import"]);
  }));

  it("navigateToImport opens the import picker's own extension tab immediately, with no confirmation, when the import upgrade flag is on", async () => {
    configSvc.getFeatureFlag.mockResolvedValue(true);
    const ngRouter = TestBed.inject(Router);
    jest.spyOn(ngRouter, "navigate");

    await component["navigateToImport"]();

    expect(importUpgradeNavigationSvc.openImportSourceSelectTab).toHaveBeenCalled();
    expect(ngRouter.navigate).not.toHaveBeenCalled();
  });

  it("ngOnInit dismisses intro carousel and opens decryption dialog for non-deleted failures", fakeAsync(() => {
    (cipherSvc.failedToDecryptCiphers$ as any).mockReturnValue(
      of([
        { id: "a", isDeleted: false },
        { id: "b", isDeleted: true },
        { id: "c", isDeleted: false },
      ]),
    );

    void component.ngOnInit();
    tick();

    expect(introSvc.setIntroCarouselDismissed).toHaveBeenCalled();

    expect(DecryptionFailureDialogComponent.open).toHaveBeenCalledWith(expect.any(Object), {
      cipherIds: ["a", "c"],
    });

    flush();
  }));

  it("ngOnInit shows the active user's own result of an import that finished in a tab", fakeAsync(() => {
    importConfirmationPopupSvc.conditionallyOpen.mockClear();
    activeAccount$.next({ id: "user-xyz" });

    void component.ngOnInit();
    tick();

    expect(importConfirmationPopupSvc.conditionallyOpen).toHaveBeenCalledTimes(1);
    expect(importConfirmationPopupSvc.conditionallyOpen).toHaveBeenCalledWith("user-xyz");

    flush();
  }));

  it("dismissVaultNudgeSpotlight forwards to NudgesService with active user id", fakeAsync(() => {
    const spy = jest.spyOn(nudgesSvc, "dismissNudge").mockResolvedValue(undefined);

    activeAccount$.next({ id: "user-xyz" });

    void component.ngOnInit();
    tick();

    void component["dismissVaultNudgeSpotlight"](NudgeType.HasVaultItems);
    tick();

    expect(spy).toHaveBeenCalledWith(NudgeType.HasVaultItems, "user-xyz");
  }));

  it("renders Premium spotlight when eligible and opens dialog on click", fakeAsync(() => {
    activeAccount$.next({
      id: "user-1",
      creationDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
    } as any);

    hasPremiumFromAnySource$.next(false);
    premiumUpsellSvc.showUpsell.mockReturnValue(true);

    nudgesSvc.showNudgeSpotlight$.mockImplementation((type: NudgeType) =>
      of(type === NudgeType.PremiumUpgrade),
    );

    const fixture = TestBed.createComponent(VaultComponent);
    const component = fixture.componentInstance;

    void component.ngOnInit();

    fixture.detectChanges();
    tick();

    fixture.detectChanges();

    const spotlights = Array.from(
      fixture.nativeElement.querySelectorAll("bit-callout"),
    ) as HTMLElement[];
    expect(spotlights.length).toBe(1);

    const spotDe = fixture.debugElement.query(By.css("bit-callout"));
    expect(spotDe).toBeTruthy();

    const button = spotDe.query(By.css("[slot='end']"));
    button.nativeElement.click();

    fixture.detectChanges();

    expect(PremiumUpgradeDialogComponent.open).toHaveBeenCalledTimes(1);
  }));

  it("renders Empty-Vault spotlight when the vault is empty and nudge is on", fakeAsync(() => {
    itemsSvc.emptyVault$.next(true);

    nudgesSvc.showNudgeSpotlight$.mockImplementation((type: NudgeType) => {
      return of(type === NudgeType.EmptyVaultNudge);
    });

    const fixture = TestBed.createComponent(VaultComponent);
    fixture.detectChanges();
    tick();

    const spotlights = queryAllSpotlights(fixture);
    expect(spotlights.length).toBe(1);

    expect(fixture.nativeElement.textContent).toContain("emptyVaultNudgeTitle");
  }));

  it("renders Has-Items spotlight when vault has items and nudge is on", fakeAsync(() => {
    itemsSvc.emptyVault$.next(false);

    (nudgesSvc.showNudgeSpotlight$ as jest.Mock).mockImplementation((type: NudgeType) => {
      return of(type === NudgeType.HasVaultItems);
    });

    const fixture = TestBed.createComponent(VaultComponent);
    fixture.detectChanges();
    tick();

    const spotlights = queryAllSpotlights(fixture);
    expect(spotlights.length).toBe(1);

    expect(fixture.nativeElement.textContent).toContain("hasItemsVaultNudgeTitle");
  }));

  it("does not render Premium spotlight when account is less than a week old", fakeAsync(() => {
    activeAccount$.next({
      id: "user-1",
      creationDate: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000), // 3 days ago
    } as any);
    hasPremiumFromAnySource$.next(false);

    (nudgesSvc.showNudgeSpotlight$ as jest.Mock).mockImplementation((type: NudgeType) => {
      return of(type === NudgeType.PremiumUpgrade);
    });

    const fixture = TestBed.createComponent(VaultComponent);
    fixture.detectChanges();
    tick();

    const spotlights = queryAllSpotlights(fixture);
    expect(spotlights.length).toBe(0);
  }));

  it("does not render Premium spotlight when user already has premium", fakeAsync(() => {
    hasPremiumFromAnySource$.next(true);

    (nudgesSvc.showNudgeSpotlight$ as jest.Mock).mockImplementation((type: NudgeType) => {
      return of(type === NudgeType.PremiumUpgrade);
    });

    const fixture = TestBed.createComponent(VaultComponent);
    fixture.detectChanges();
    tick();

    const spotlights = queryAllSpotlights(fixture);
    expect(spotlights.length).toBe(0);
  }));

  describe("AutoConfirmExtensionSetupDialog", () => {
    beforeEach(() => {
      autoConfirmDialogSpy.mockClear();
    });

    it("opens dialog when canManage is true and showBrowserNotification is undefined", fakeAsync(() => {
      autoConfirmSvc.canManageAutoConfirm$.mockReturnValue(of(true));
      autoConfirmSvc.configuration$.mockReturnValue(
        of({
          enabled: false,
          showSetupDialog: true,
          showBrowserNotification: undefined,
        }),
      );

      const fixture = TestBed.createComponent(VaultComponent);
      const component = fixture.componentInstance;

      void component.ngOnInit();
      tick();

      expect(autoConfirmDialogSpy).toHaveBeenCalledWith(expect.any(Object));
    }));

    it("does not open dialog when showBrowserNotification is false", fakeAsync(() => {
      autoConfirmSvc.canManageAutoConfirm$.mockReturnValue(of(true));
      autoConfirmSvc.configuration$.mockReturnValue(
        of({
          enabled: false,
          showSetupDialog: true,
          showBrowserNotification: false,
        }),
      );

      const fixture = TestBed.createComponent(VaultComponent);
      const component = fixture.componentInstance;

      void component.ngOnInit();
      tick();

      expect(autoConfirmDialogSpy).not.toHaveBeenCalled();
    }));

    it("does not open dialog when showBrowserNotification is true", fakeAsync(() => {
      autoConfirmSvc.canManageAutoConfirm$.mockReturnValue(of(true));
      autoConfirmSvc.configuration$.mockReturnValue(
        of({
          enabled: true,
          showSetupDialog: true,
          showBrowserNotification: true,
        }),
      );

      const fixture = TestBed.createComponent(VaultComponent);
      const component = fixture.componentInstance;

      void component.ngOnInit();
      tick();

      expect(autoConfirmDialogSpy).not.toHaveBeenCalled();
    }));

    it("does not open dialog when canManage is false even if showBrowserNotification is undefined", fakeAsync(() => {
      autoConfirmSvc.canManageAutoConfirm$.mockReturnValue(of(false));
      autoConfirmSvc.configuration$.mockReturnValue(
        of({
          enabled: false,
          showSetupDialog: true,
          showBrowserNotification: undefined,
        }),
      );

      const fixture = TestBed.createComponent(VaultComponent);
      const component = fixture.componentInstance;

      void component.ngOnInit();
      tick();

      expect(autoConfirmDialogSpy).not.toHaveBeenCalled();
    }));

    it("calls bulkAutoConfirmPendingUsers when user enables auto-confirm via setup dialog", fakeAsync(() => {
      autoConfirmSvc.canManageAutoConfirm$.mockReturnValue(of(true));
      autoConfirmSvc.configuration$.mockReturnValue(
        of({
          enabled: false,
          showSetupDialog: true,
          showBrowserNotification: undefined,
        }),
      );
      autoConfirmDialogSpy.mockImplementation((_: DialogService) => ({ closed: of(true) }) as any);

      const fixture = TestBed.createComponent(VaultComponent);
      const component = fixture.componentInstance;

      void component.ngOnInit();
      tick();

      expect(autoConfirmSvc.bulkAutoConfirmPendingUsers).toHaveBeenCalledWith(expect.any(String));
    }));

    it("does not call bulkAutoConfirmPendingUsers when user dismisses setup dialog", fakeAsync(() => {
      autoConfirmSvc.canManageAutoConfirm$.mockReturnValue(of(true));
      autoConfirmSvc.configuration$.mockReturnValue(
        of({
          enabled: false,
          showSetupDialog: true,
          showBrowserNotification: undefined,
        }),
      );
      autoConfirmDialogSpy.mockImplementation((_: DialogService) => ({ closed: of(false) }) as any);

      const fixture = TestBed.createComponent(VaultComponent);
      const component = fixture.componentInstance;

      void component.ngOnInit();
      tick();

      expect(autoConfirmSvc.bulkAutoConfirmPendingUsers).not.toHaveBeenCalled();
    }));
  });

  describe("NewExperienceDialog", () => {
    function initVault() {
      const fixture = TestBed.createComponent(VaultComponent);
      void fixture.componentInstance.ngOnInit();
      tick();
    }

    beforeEach(() => {
      vaultTourSvc.start.mockClear();
      newExperienceDialogSpy.mockClear();
      newExperienceDialogSpy.mockResolvedValue(NewExperienceDialogResult.Dismissed);
      nudgesSvc.showNudgeSpotlight$.mockImplementation((type: NudgeType) =>
        of(type === NudgeType.Vfo1NewExperience),
      );
      introCarouselState$.next(true);
      serverSettings$.next(new ServerSettings());
    });

    afterEach(() => {
      nudgesSvc.showNudgeSpotlight$.mockImplementation((_type: NudgeType) => of(false));
    });

    it("opens the dialog when the nudge is active and onboarding was already dismissed", fakeAsync(() => {
      initVault();

      expect(newExperienceDialogSpy).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          userId: "user-1",
          lightImgSrc: expect.stringContaining("new-experience.light.png"),
          darkImgSrc: expect.stringContaining("new-experience.dark.png"),
        }),
      );
    }));

    it("holds the dialog back on an open that showed the result of an import", fakeAsync(() => {
      importConfirmationPopupSvc.conditionallyOpen.mockResolvedValueOnce(true);

      initVault();

      expect(newExperienceDialogSpy).not.toHaveBeenCalled();
    }));

    it("opens the dialog when there was no import result to show", fakeAsync(() => {
      importConfirmationPopupSvc.conditionallyOpen.mockResolvedValueOnce(false);

      initVault();

      expect(newExperienceDialogSpy).toHaveBeenCalled();
    }));

    it("holds the dialog back on an open that showed the reverse Premium trial welcome", fakeAsync(() => {
      premiumTrialWelcomeSvc.conditionallyOpen.mockResolvedValueOnce(undefined);

      initVault();

      expect(newExperienceDialogSpy).not.toHaveBeenCalled();
    }));

    it.each([true, false])(
      "tells the trial, once its prompts are done, whether an import result was shown: %s",
      fakeAsync((showedImportResult: boolean) => {
        importConfirmationPopupSvc.conditionallyOpen.mockResolvedValueOnce(showedImportResult);

        initVault();

        expect(premiumTrialFirstRunSvc.promptsOpened).toHaveBeenCalledTimes(1);
        expect(premiumTrialFirstRunSvc.promptsOpened).toHaveBeenCalledWith("user-1", {
          showedImportResult,
        });
      }),
    );

    it("tells the trial only after the welcome and new experience prompts have opened", fakeAsync(() => {
      importConfirmationPopupSvc.conditionallyOpen.mockResolvedValueOnce(false);

      initVault();

      const told = premiumTrialFirstRunSvc.promptsOpened.mock.invocationCallOrder[0];
      expect(told).toBeGreaterThan(
        premiumTrialWelcomeSvc.conditionallyOpen.mock.invocationCallOrder[0],
      );
      expect(told).toBeGreaterThan(newExperienceDialogSpy.mock.invocationCallOrder[0]);
    }));

    describe("after the trial welcome", () => {
      const popoverShown = (fixture: ComponentFixture<VaultComponent>) =>
        fixture.debugElement
          .query(By.directive(PremiumTrialChipPopoverStubComponent))
          .componentInstance.show() as boolean;

      function initVaultWithFixture() {
        const fixture = TestBed.createComponent(VaultComponent);
        fixture.detectChanges();
        tick();
        fixture.detectChanges();
        return fixture;
      }

      it("points at the trial chip when the welcome is closed without a choice", fakeAsync(() => {
        premiumTrialWelcomeSvc.conditionallyOpen.mockResolvedValueOnce(undefined);

        const fixture = initVaultWithFixture();

        expect(popoverShown(fixture)).toBe(true);
        flush();
      }));

      it.each([PremiumTrialWelcomeResult.ImportItems, PremiumTrialWelcomeResult.AddItem])(
        "does not point at the chip when the user chose %s",
        fakeAsync((choice: PremiumTrialWelcomeResult) => {
          configSvc.getFeatureFlag.mockResolvedValue(false);
          jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
          premiumTrialWelcomeSvc.conditionallyOpen.mockResolvedValueOnce(choice);

          const fixture = initVaultWithFixture();

          expect(popoverShown(fixture)).toBe(false);
          flush();
        }),
      );

      it("does not point at the chip on an open that did not show the welcome", fakeAsync(() => {
        const fixture = initVaultWithFixture();

        expect(popoverShown(fixture)).toBe(false);
        flush();
      }));
    });

    it("holds the trial welcome back on an open that showed the result of an import", fakeAsync(() => {
      importConfirmationPopupSvc.conditionallyOpen.mockResolvedValueOnce(true);

      initVault();

      expect(premiumTrialWelcomeSvc.conditionallyOpen).not.toHaveBeenCalled();
    }));

    it("opens the importer when the user chooses to import from the trial welcome", fakeAsync(() => {
      configSvc.getFeatureFlag.mockResolvedValue(false);
      const navigate = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
      premiumTrialWelcomeSvc.conditionallyOpen.mockResolvedValueOnce(
        PremiumTrialWelcomeResult.ImportItems,
      );

      initVault();

      expect(navigate).toHaveBeenCalledWith(["/import"]);
    }));

    it("opens the new item menu when the user chooses to add an item from the trial welcome", fakeAsync(() => {
      const openNewItemMenu = jest
        .spyOn(AppVaultFabComponent.prototype, "openNewItemMenu")
        .mockImplementation();
      let choose!: (result: PremiumTrialWelcomeResult) => void;
      premiumTrialWelcomeSvc.conditionallyOpen.mockReturnValueOnce(
        new Promise<PremiumTrialWelcomeResult>((resolve) => (choose = resolve)),
      );
      const fixture = TestBed.createComponent(VaultComponent);
      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      choose(PremiumTrialWelcomeResult.AddItem);
      tick();

      expect(openNewItemMenu).toHaveBeenCalledTimes(1);
    }));

    it("stays on the vault when the user closes the trial welcome without choosing", fakeAsync(() => {
      const navigate = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
      premiumTrialWelcomeSvc.conditionallyOpen.mockResolvedValueOnce(undefined);

      initVault();

      expect(navigate).not.toHaveBeenCalled();
    }));

    it("looks for an import result only after data ownership enforcement has finished", fakeAsync(() => {
      let finish!: () => void;
      (vaultItemsTransferSvc.enforceOrganizationDataOwnership as jest.Mock).mockReturnValueOnce(
        new Promise<void>((resolve) => (finish = resolve)),
      );

      initVault();

      expect(importConfirmationPopupSvc.conditionallyOpen).not.toHaveBeenCalled();

      finish();
      tick();

      expect(importConfirmationPopupSvc.conditionallyOpen).toHaveBeenCalledTimes(1);
    }));

    it("leaves the nudge undismissed on an open that showed the result of an import", fakeAsync(() => {
      importConfirmationPopupSvc.conditionallyOpen.mockResolvedValueOnce(true);

      initVault();

      expect(nudgesSvc.dismissNudge).not.toHaveBeenCalledWith(
        NudgeType.Vfo1NewExperience,
        expect.anything(),
      );
    }));

    it("opens the dialog on the next open, after an open that showed the result of an import", fakeAsync(() => {
      importConfirmationPopupSvc.conditionallyOpen
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);

      initVault();

      expect(newExperienceDialogSpy).not.toHaveBeenCalled();

      initVault();

      expect(newExperienceDialogSpy).toHaveBeenCalledTimes(1);
    }));

    it("leaves dismissing the nudge to the dialog's actions", fakeAsync(() => {
      newExperienceDialogSpy.mockReturnValue(new Promise(() => {}));

      initVault();

      expect(nudgesSvc.dismissNudge).not.toHaveBeenCalledWith(
        NudgeType.Vfo1NewExperience,
        expect.anything(),
      );
    }));

    it("does not open the dialog when the nudge is already dismissed", fakeAsync(() => {
      nudgesSvc.showNudgeSpotlight$.mockImplementation((_type: NudgeType) => of(false));

      initVault();

      expect(newExperienceDialogSpy).not.toHaveBeenCalled();
    }));

    it("does not open the dialog for a user who has not dismissed the onboarding welcome", fakeAsync(() => {
      introCarouselState$.next(false);

      initVault();

      expect(newExperienceDialogSpy).not.toHaveBeenCalled();
    }));

    it("does not open the dialog when the server suppresses onboarding interstitials", fakeAsync(() => {
      serverSettings$.next(new ServerSettings({ suppressOnboardingInterstitials: true }));

      initVault();

      expect(newExperienceDialogSpy).not.toHaveBeenCalled();
    }));

    it("starts the vault tour when the user chooses to explore", fakeAsync(() => {
      newExperienceDialogSpy.mockResolvedValue(NewExperienceDialogResult.Explore);

      initVault();

      expect(vaultTourSvc.start).toHaveBeenCalledWith("user-1");
    }));

    it("does not start the vault tour when the dialog is dismissed", fakeAsync(() => {
      initVault();

      expect(vaultTourSvc.start).not.toHaveBeenCalled();
    }));

    it("does not start the vault tour when the dialog never opens", fakeAsync(() => {
      introCarouselState$.next(false);

      initVault();

      expect(vaultTourSvc.start).not.toHaveBeenCalled();
    }));

    it("leaves the nudge undismissed when the dialog never opens", fakeAsync(() => {
      introCarouselState$.next(false);

      initVault();

      expect(nudgesSvc.dismissNudge).not.toHaveBeenCalledWith(
        NudgeType.Vfo1NewExperience,
        expect.anything(),
      );
    }));
  });

  describe("FillAssistDefaultOnDialog", () => {
    function initVault() {
      const fixture = TestBed.createComponent(VaultComponent);
      void fixture.componentInstance.ngOnInit();
      tick();
    }

    beforeEach(() => {
      (fillAssistDefaultOnDialogSvc.conditionallyOpen$ as jest.Mock).mockClear();
      introCarouselState$.next(true);
      serverSettings$.next(new ServerSettings());
    });

    it("subscribes to the fill assist flow when no import result is shown", fakeAsync(() => {
      importConfirmationPopupSvc.conditionallyOpen.mockResolvedValueOnce(false);

      initVault();

      expect(fillAssistDefaultOnDialogSvc.conditionallyOpen$).toHaveBeenCalledWith("user-1");
    }));

    it("skips the fill assist flow when an import result is shown", fakeAsync(() => {
      importConfirmationPopupSvc.conditionallyOpen.mockResolvedValueOnce(true);

      initVault();

      expect(fillAssistDefaultOnDialogSvc.conditionallyOpen$).not.toHaveBeenCalled();
    }));

    it("skips the fill assist flow on an open that showed the reverse Premium trial welcome", fakeAsync(() => {
      premiumTrialWelcomeSvc.conditionallyOpen.mockResolvedValueOnce(undefined);

      initVault();

      expect(fillAssistDefaultOnDialogSvc.conditionallyOpen$).not.toHaveBeenCalled();
    }));
  });
});
