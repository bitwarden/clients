import { LiveAnnouncer } from "@angular/cdk/a11y";
import { ChangeDetectionStrategy, Component, input, signal } from "@angular/core";
import { ComponentFixture, TestBed, fakeAsync, tick } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { Router } from "@angular/router";
import { RouterTestingModule } from "@angular/router/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { ViewCacheService } from "@bitwarden/angular/platform/view-cache";
import { WINDOW } from "@bitwarden/angular/services/injection-tokens";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { EventCollectionService } from "@bitwarden/common/dirt/event-logs";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherId, OrganizationId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { NoopRevealedCipherService } from "@bitwarden/common/vault/services/noop-revealed-cipher.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { SearchTextDebounceInterval } from "@bitwarden/common/vault/services/search.service";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import {
  ChipFilterOption,
  CompactModeService,
  DialogService,
  FilterMenuComponent,
  FilterOptionRow,
  FilterSectionComponent,
  ToastService,
} from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";
import { StateProvider } from "@bitwarden/state";
import { ShareLinkService } from "@bitwarden/tools-share";
import {
  CoachmarkService,
  NO_FOLDER,
  PASSKEY_FILTER,
  PasswordRepromptService,
  VAULT_ITEM_FILTER,
  VaultCopyButtonsService,
  VaultItemFilter,
  VaultNavItemType,
  VaultNavService,
  VaultScopeType,
  VaultsNavViewModel,
} from "@bitwarden/vault";

import { ImportUpgradeNavigationService } from "../../../../../tools/popup/settings/import/import-upgrade-navigation.service";
import { VaultPopupAutofillService } from "../../../services/vault-popup-autofill.service";
import { VaultPopupItemsService } from "../../../services/vault-popup-items.service";
import { VaultPopupListTableFiltersService } from "../../../services/vault-popup-list-table-filters.service";
import { VaultPopupListTableService } from "../../../services/vault-popup-list-table.service";
import { VaultPopupLoadingService } from "../../../services/vault-popup-loading.service";
import { VaultPopupSectionService } from "../../../services/vault-popup-section.service";
import { VaultPopupTourService } from "../../../services/vault-popup-tour.service";
import { PopupCipherViewLike } from "../../../views/popup-cipher.view";
import { VAULT_ROW_ICON, VaultRowIcon } from "../vault-row-slots/vault-row-icon.token";

import { VaultPopupListTableComponent } from "./vault-popup-list-table.component";

const makeCipher = (overrides: Partial<PopupCipherViewLike> = {}): PopupCipherViewLike =>
  ({
    id: "cipher-1",
    name: "Test Login",
    type: CipherType.Login,
    login: { username: "user@example.com", uris: [] },
    favorite: false,
    reprompt: 0,
    organizationId: null,
    collectionIds: [],
    edit: true,
    viewPassword: true,
    collections: [],
    ...overrides,
  }) as any;

// A section-tagged row. `actions` is irrelevant to the section/type predicates under test here
// (they read only `_section`/`type`); the resolved actions are covered in the service spec.
const makeRow = (
  section: "autofill" | "favorites" | "allItems",
  overrides: Partial<PopupCipherViewLike> = {},
) => ({ cipher: makeCipher(overrides), _section: section, actions: {} }) as any;

/** A login with a passkey, as a `CipherView` holds it. */
const makePasskeyCipher = (overrides: Partial<PopupCipherViewLike> = {}): PopupCipherViewLike =>
  makeCipher({
    login: { username: "user@example.com", uris: [], fido2Credentials: [{}] },
    ...overrides,
  } as Partial<PopupCipherViewLike>);

/** A contributed filter key unlike any built-in one, so the table must use the provider's key. */
const FILTER_KEY = "accessStatus";

@Component({
  selector: "test-row-icon",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span data-testid="row-icon">{{ cipher()?.id }}</span>`,
})
class TestRowIconComponent {
  readonly cipher = input<CipherViewLike | null>(null);
}

describe("VaultPopupListTableComponent", () => {
  let fixture: ComponentFixture<VaultPopupListTableComponent>;
  let component: VaultPopupListTableComponent;
  let router: Router;

  const currentTabIsOnBlocklist$ = new BehaviorSubject<boolean>(false);
  const autoFillCiphers$ = new BehaviorSubject<PopupCipherViewLike[]>([]);
  const favoriteCiphers$ = new BehaviorSubject<PopupCipherViewLike[]>([]);
  const filteredCiphers$ = new BehaviorSubject<PopupCipherViewLike[]>([]);
  const loading$ = new BehaviorSubject<boolean>(false);
  const searchText = signal("");
  const hasSearchText$ = new BehaviorSubject<boolean>(false);
  const emptyVault$ = new BehaviorSubject<boolean>(false);
  const hasFilterApplied$ = new BehaviorSubject<boolean>(false);
  const autofillAllowed$ = new BehaviorSubject<boolean>(true);
  const clickItemsToAutofillVaultView$ = new BehaviorSubject<boolean>(true);
  const liveAnnouncer = mock<LiveAnnouncer>();

  const configService = {
    getFeatureFlag$: jest.fn().mockReturnValue(of(false)),
    getFeatureFlag: jest.fn().mockResolvedValue(false),
  };

  const importUpgradeNavigationService = mock<ImportUpgradeNavigationService>();

  const vaultPopupAutofillService = {
    currentTabIsOnBlocklist$: currentTabIsOnBlocklist$.asObservable(),
    autofillAllowed$: autofillAllowed$.asObservable(),
    doAutofill: jest.fn(),
  };

  /** Unsearched active ciphers; the folder chip's options come from here, not the rendered rows. */
  const activeCiphers$ = new BehaviorSubject<PopupCipherViewLike[]>([]);

  const vaultPopupItemsService = {
    activeCiphers$: activeCiphers$.asObservable(),
    autoFillCiphers$: autoFillCiphers$.asObservable(),
    favoriteCiphers$: favoriteCiphers$.asObservable(),
    filteredCiphers$: filteredCiphers$.asObservable(),
    loading$: loading$.asObservable(),
    searchText,
    hasSearchText$: hasSearchText$.asObservable(),
    emptyVault$: emptyVault$.asObservable(),
    hasFilterApplied$: hasFilterApplied$.asObservable(),
    applyScopedFilter: jest.fn(),
  };

  const vaultPopupLoadingService = {
    loading$: loading$.asObservable(),
  };

  const vaultPopupSectionService = {
    getOpenDisplayStateForSection: jest.fn().mockReturnValue(() => true),
    updateSectionOpenStoredState: jest.fn(),
  };

  const cipherTypes$ = new BehaviorSubject<ChipFilterOption<CipherType>[]>([]);
  const organizations$ = new BehaviorSubject<ChipFilterOption<Organization>[]>([]);
  const collections$ = new BehaviorSubject<ChipFilterOption<CollectionView>[]>([]);
  let listTableSvc: VaultPopupListTableService;
  const folders$ = new BehaviorSubject<ChipFilterOption<FolderView>[]>([]);

  /** Whether the vault in view is suspended, which blanks the rows. */
  const suspendedVault$ = new BehaviorSubject<boolean>(false);
  const organizationNames$ = new BehaviorSubject<Map<string, string>>(new Map());

  /** The contributed filter chip. Null leaves the seam unprovided, as in OSS builds. */
  let itemFilter: VaultItemFilter | null = null;
  /** The row icon slot. Null leaves it unprovided. */
  let rowIcon: VaultRowIcon | null = null;
  const contributedOptions$ = new BehaviorSubject<
    { id: string; name: string; icon: "bwi-lock"; tileVariant?: "danger" }[]
  >([]);
  const contributedMatches$ = new BehaviorSubject<
    ReadonlyMap<string, ReadonlySet<CipherId>> | undefined
  >(undefined);

  const vaultPopupListTableFiltersService = {
    restoreFilters$: jest.fn().mockReturnValue(of({})),
    saveFilters: jest.fn(),
    filterDialogOpen: signal(false),
    selectedFilters$: of({
      cipherType: null,
      organization: [] as string[],
      collection: [] as string[],
      folder: [] as string[],
    }),
    cipherTypes$: cipherTypes$.asObservable(),
    organizations$: organizations$.asObservable(),
    organizationNames$: organizationNames$.asObservable(),
    collections$: collections$.asObservable(),
    folders$: folders$.asObservable(),
  };

  /** Like the popup's view cache, every `signal()` call seeds from the snapshot taken at popup open. */
  let viewCacheSnapshot: Record<string, unknown>;

  const compactModeEnabled$ = new BehaviorSubject<boolean>(false);
  const compactModeService = {
    enabled$: compactModeEnabled$.asObservable(),
  };

  /** A personal vault plus one organization — the account the scoped empty states are read against. */
  const PERSONAL_AND_ORG_VAULTS: VaultsNavViewModel = {
    vaults: [
      {
        id: "test-user-id",
        label: "My vault",
        icon: "bwi-user",
        type: VaultNavItemType.Personal,
        enabled: true,
      },
      {
        id: "org-1",
        label: "Acme",
        icon: "bwi-business",
        type: VaultNavItemType.Organization,
        enabled: true,
      },
    ],
    organizationDataOwnership: false,
  };

  /** The account's vaults, which name the scoped vault in the empty state and pluralize its copy. */
  const nav$ = new BehaviorSubject<VaultsNavViewModel>({
    vaults: [],
    organizationDataOwnership: false,
  });
  const vaultNavService = {
    viewModel$: jest.fn().mockReturnValue(nav$.asObservable()),
  };

  /** No tour step is active; the filters tour is covered by its own spec. */
  const coachmarkService = mock<CoachmarkService>({ isStepActive: () => false });
  /** Whether the tour holds the filter dialog open. */
  const tourFilterDialogOpen = signal(false);

  beforeEach(async () => {
    jest.clearAllMocks();
    tourFilterDialogOpen.set(false);
    // `clearAllMocks` resets calls but not implementations, so restore the default open state.
    vaultPopupSectionService.getOpenDisplayStateForSection.mockReturnValue(() => true);
    configService.getFeatureFlag.mockResolvedValue(false);
    currentTabIsOnBlocklist$.next(false);
    autoFillCiphers$.next([]);
    favoriteCiphers$.next([]);
    filteredCiphers$.next([]);
    activeCiphers$.next([]);
    loading$.next(false);
    searchText.set("");
    hasSearchText$.next(false);
    hasFilterApplied$.next(false);
    autofillAllowed$.next(true);
    clickItemsToAutofillVaultView$.next(true);
    configService.getFeatureFlag$.mockReturnValue(of(false));
    compactModeEnabled$.next(false);
    cipherTypes$.next([]);
    organizations$.next([]);
    organizationNames$.next(new Map());
    collections$.next([]);
    folders$.next([]);
    vaultPopupListTableFiltersService.filterDialogOpen.set(false);
    vaultPopupListTableFiltersService.restoreFilters$.mockReturnValue(of({}));
    itemFilter = null;
    rowIcon = null;
    contributedOptions$.next([]);
    contributedMatches$.next(undefined);
    viewCacheSnapshot = {};
    nav$.next({ vaults: [], organizationDataOwnership: false });
    vaultNavService.viewModel$.mockReturnValue(nav$.asObservable());
    liveAnnouncer.announce.mockClear();

    await createFixture();
  });

  /** Builds the testing module and the component; `itemFilter` is read when it is first injected. */
  async function createFixture() {
    await TestBed.configureTestingModule({
      imports: [VaultPopupListTableComponent, NoopAnimationsModule, RouterTestingModule],
      providers: [
        { provide: LogService, useValue: mock<LogService>() },
        { provide: CoachmarkService, useValue: coachmarkService },
        {
          provide: VaultPopupTourService,
          useValue: { sharedFoldersRow: signal(null), filterDialogOpen: tourFilterDialogOpen },
        },
        { provide: WINDOW, useValue: window },
        {
          provide: ViewCacheService,
          useValue: {
            signal: ({ key, initialValue }: { key: string; initialValue: unknown }) =>
              signal(key in viewCacheSnapshot ? viewCacheSnapshot[key] : initialValue),
          },
        },
        { provide: ConfigService, useValue: configService },
        { provide: VAULT_ITEM_FILTER, useFactory: () => itemFilter },
        { provide: VAULT_ROW_ICON, useFactory: () => rowIcon },
        { provide: ImportUpgradeNavigationService, useValue: importUpgradeNavigationService },
        { provide: VaultPopupAutofillService, useValue: vaultPopupAutofillService },
        { provide: VaultSettingsService, useValue: { clickItemsToAutofillVaultView$ } },
        { provide: VaultPopupItemsService, useValue: vaultPopupItemsService },
        { provide: VaultPopupLoadingService, useValue: vaultPopupLoadingService },
        { provide: VaultPopupSectionService, useValue: vaultPopupSectionService },
        {
          provide: VaultPopupListTableFiltersService,
          useValue: vaultPopupListTableFiltersService,
        },
        { provide: CompactModeService, useValue: compactModeService },
        { provide: VaultNavService, useValue: vaultNavService },
        { provide: I18nService, useValue: mock<I18nService>({ t: (k: string) => k }) },
        { provide: LiveAnnouncer, useValue: liveAnnouncer },
        { provide: RevealedCipherService, useClass: NoopRevealedCipherService },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: AccountService, useValue: { activeAccount$: of({ id: "test-user-id" }) } },
        { provide: PasswordRepromptService, useValue: mock<PasswordRepromptService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        // Providers for the child components rendered in each row (vault-icon, copy actions,
        // more-options menu), mirroring the Storybook setup.
        {
          provide: EnvironmentService,
          useValue: { environment$: of({ getIconsUrl: () => "https://icons.bitwarden.net" }) },
        },
        { provide: DomainSettingsService, useValue: { showFavicons$: of(true) } },
        { provide: VaultCopyButtonsService, useValue: { showQuickCopyActions$: of(false) } },
        {
          provide: StateProvider,
          useValue: {
            getUserState$: () => of({ hasSeen: true, hasDismissed: true }),
            getUser: () => ({ update: async () => {} }),
          },
        },
        { provide: RestrictedItemTypesService, useValue: { restricted$: of([]) } },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: ToastService, useValue: {} },
        { provide: OrganizationService, useValue: { hasOrganizations: () => of(false) } },
        {
          provide: CipherAuthorizationService,
          useValue: { canDeleteCipher$: () => of(false), canCloneCipher$: () => of(false) },
        },
        { provide: CollectionService, useValue: { decryptedCollections$: () => of([]) } },
        { provide: CipherArchiveService, useValue: { userCanArchive$: () => of(false) } },
        { provide: EventCollectionService, useValue: {} },
        { provide: TotpService, useValue: {} },
        {
          provide: BillingAccountProfileStateService,
          useValue: { hasPremiumFromAnySource$: () => of(true) },
        },
        // The rows' more-options menu hosts the share entry point, which asks whether the
        // item can be shared. Stubbed so the real service is not constructed.
        { provide: ShareLinkService, useValue: { cipherCanBeShared$: () => of(false) } },
      ],
    }).compileComponents();

    listTableSvc = TestBed.inject(VaultPopupListTableService);
    // Driven directly: these test the blanking, not how the state is derived.
    Object.defineProperty(listTableSvc, "suspendedVault$", { value: suspendedVault$ });
    listTableSvc.setScope(null);
    fixture = TestBed.createComponent(VaultPopupListTableComponent);
    component = fixture.componentInstance;
    router = TestBed.inject(Router);
    jest.spyOn(router, "navigate").mockResolvedValue(true);
  }

  describe("collapsible sections", () => {
    const headerToggle = (label: string): HTMLButtonElement | undefined =>
      Array.from(fixture.nativeElement.querySelectorAll("button[aria-expanded]")).find((button) =>
        (button as HTMLButtonElement).textContent?.includes(label),
      ) as HTMLButtonElement | undefined;

    /**
     * The table virtualizes its rows into a `height="fill"` viewport, which measures 0 in JSDOM and
     * renders nothing — so the host needs a real height before the group headers exist to click.
     */
    const render = async () => {
      favoriteCiphers$.next([makeCipher({ id: "fav-1", favorite: true })]);
      filteredCiphers$.next([makeCipher({ id: "all-1" })]);
      fixture.nativeElement.style.height = "600px";
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it("persists the collapsed state when the user collapses a section", async () => {
      await render();

      const toggle = headerToggle("favorites");
      expect(toggle).toBeDefined();
      expect(toggle!.getAttribute("aria-expanded")).toBe("true");

      toggle!.click();
      fixture.detectChanges();

      expect(vaultPopupSectionService.updateSectionOpenStoredState).toHaveBeenCalledWith(
        "favorites",
        false,
      );
      expect(headerToggle("favorites")!.getAttribute("aria-expanded")).toBe("false");
    });

    it("persists the expanded state when the user re-expands a section", async () => {
      // Seeded before the first render rather than by rebuilding the fixture: a second live
      // fixture fights the first over the scroll host.
      vaultPopupSectionService.getOpenDisplayStateForSection.mockReturnValue(() => false);
      await render();

      const toggle = headerToggle("favorites");
      expect(toggle!.getAttribute("aria-expanded")).toBe("false");

      toggle!.click();
      fixture.detectChanges();

      expect(vaultPopupSectionService.updateSectionOpenStoredState).toHaveBeenCalledWith(
        "favorites",
        true,
      );
    });
  });

  describe("empty autofill tip", () => {
    /** See the note on the collapsible sections' `render` — the virtualized viewport needs a height. */
    const render = async () => {
      filteredCiphers$.next([makeCipher({ id: "all-1" })]);
      fixture.nativeElement.style.height = "600px";
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    /** Group headers render as `columnheader`; a group description renders as a `cell`. */
    const sectionHeaders = (): string[] =>
      Array.from(fixture.nativeElement.querySelectorAll("[role=row] [role=columnheader]")).map(
        (header) => (header as HTMLElement).textContent ?? "",
      );

    const descriptions = (): string[] =>
      Array.from(fixture.nativeElement.querySelectorAll("[role=row] [role=cell]")).map(
        (cell) => (cell as HTMLElement).textContent ?? "",
      );

    it("keeps the empty autofill section and shows the tip", async () => {
      await render();

      expect(component["showEmptyAutofillTip"]()).toBe(true);
      expect(component["autofillDescription"]()).toBe("autofillSuggestionsTip");
      expect(sectionHeaders().some((text) => text.includes("autofillSuggestions"))).toBe(true);
      expect(descriptions().some((text) => text.includes("autofillSuggestionsTip"))).toBe(true);
    });

    it("hides the empty autofill section when a filter is applied", async () => {
      hasFilterApplied$.next(true);
      await render();

      expect(component["showEmptyAutofillTip"]()).toBe(false);
      expect(component["autofillDescription"]()).toBeUndefined();
      expect(sectionHeaders().some((text) => text.includes("autofillSuggestions"))).toBe(false);
    });

    it("drops the tip once a login is suggested", async () => {
      autoFillCiphers$.next([makeCipher({ id: "autofill-1" })]);
      await render();

      expect(component["showEmptyAutofillTip"]()).toBe(false);
      expect(sectionHeaders().some((text) => text.includes("autofillSuggestions"))).toBe(true);
      expect(descriptions().some((text) => text.includes("autofillSuggestionsTip"))).toBe(false);
    });
  });

  /**
   * Rows are filtered upstream, so the table's own row count can't tell a zero-result search from
   * an empty vault — both leave it with zero rows. `EmptyVaultComponent`, projected into the
   * table's empty slot, resolves the right copy from `hasItems`/`filterValues`/scope inputs instead.
   */
  describe("empty state", () => {
    /** `bit-search`'s CVA `writeValue` — the real trigger `bit-table-v2` reads `filterValues().search` off. */
    const setSearchText = (text: string) => {
      const search = fixture.debugElement.query(By.css("bit-search")).componentInstance as {
        writeValue: (value: string) => void;
      };
      search.writeValue(text);
    };

    it("shows the search-specific copy with a working clear-search action when a search matches nothing", () => {
      emptyVault$.next(false);
      hasSearchText$.next(true);
      filteredCiphers$.next([]);
      fixture.detectChanges();
      setSearchText("no-match");
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent;
      expect(text).toContain("noItemsMatchSearchTerm");
      expect(text).toContain("clearSearch");
      expect(text).not.toContain("noItemsInVaults");
    });

    it("clicking clear-search clears the search box", () => {
      emptyVault$.next(false);
      hasSearchText$.next(true);
      filteredCiphers$.next([]);
      fixture.detectChanges();
      setSearchText("no-match");
      fixture.detectChanges();

      const clearButton = fixture.debugElement
        .queryAll(By.css("button"))
        .find((el) => el.nativeElement.textContent.includes("clearSearch"));
      clearButton!.nativeElement.click();

      expect(component["searchText"]).toBe("");
    });

    it("shows the multiple-vaults copy with an import CTA when the account is genuinely empty", () => {
      nav$.next(PERSONAL_AND_ORG_VAULTS);
      emptyVault$.next(true);
      hasSearchText$.next(false);
      filteredCiphers$.next([]);
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent;
      expect(text).toContain("noItemsInVaults");
      expect(text).toContain("emptyVaultsDescription");
      expect(text).toContain("importItems");
      expect(text).not.toContain("noItemsMatchSearchTerm");
    });

    /**
     * The scoped-vault empty states read the live scope, not the account-wide one: a member whose
     * personal vault has items can still scope to an empty organization, and the plural "your
     * vaults are empty" copy would be wrong there.
     */
    it("names the scoped organization when its vault is empty but the account has items", () => {
      nav$.next(PERSONAL_AND_ORG_VAULTS);
      // The account has items — they just all live in the personal vault.
      emptyVault$.next(false);
      hasSearchText$.next(false);
      filteredCiphers$.next([]);
      listTableSvc.setScope({
        type: VaultScopeType.Organization,
        organizationId: "org-1" as OrganizationId,
      });
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent;
      expect(text).toContain("noItemsInOrganizationVault");
      expect(text).not.toContain("noItemsInVaults");
    });

    it("shows the personal-vault copy when the scoped personal vault is empty", () => {
      nav$.next(PERSONAL_AND_ORG_VAULTS);
      emptyVault$.next(false);
      hasSearchText$.next(false);
      filteredCiphers$.next([]);
      listTableSvc.setScope({ type: VaultScopeType.MyVault });
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent;
      expect(text).toContain("noItemsInMyVault");
      expect(text).not.toContain("noItemsInVaults");
    });

    describe("deactivated organization", () => {
      beforeEach(() => {
        // First render so toObservable(showDeactivatedOrg) consumes the initial false via skip(1).
        // Tests can then observe the transition to true when the suspended state is set below.
        fixture.detectChanges();
        filteredCiphers$.next([makeCipher({ organizationId: "org-1" })]);
        suspendedVault$.next(true);
        fixture.detectChanges();
      });

      it("withholds the rows and shows the deactivated notice", () => {
        expect(component["rows"]()).toEqual([]);

        const text = fixture.nativeElement.textContent;
        expect(text).toContain("organizationIsDeactivated");
        expect(text).toContain("contactYourOrgAdmin");
        expect(text).not.toContain("nothingToShow");
      });

      it("keeps the toolbar mounted so the filter stays clearable", () => {
        expect(fixture.nativeElement.querySelector("bit-table-toolbar")).not.toBeNull();
        expect(fixture.nativeElement.querySelector("bit-search")).not.toBeNull();
      });

      it("restores the rows once the filter moves off the suspended organization", () => {
        suspendedVault$.next(false);
        fixture.detectChanges();

        expect(component["rows"]()).toHaveLength(1);
        expect(fixture.nativeElement.textContent).not.toContain("organizationIsDeactivated");
      });

      it("announces the notice", () => {
        expect(liveAnnouncer.announce).toHaveBeenCalledWith(
          "organizationIsDeactivated contactYourOrgAdmin",
          "polite",
        );
      });

      it("does not announce again when the filter moves off the suspended organization", () => {
        liveAnnouncer.announce.mockClear();

        suspendedVault$.next(false);
        fixture.detectChanges();

        expect(liveAnnouncer.announce).not.toHaveBeenCalled();
      });
    });
  });

  describe("row icon slot", () => {
    const render = async () => {
      filteredCiphers$.next([makeCipher({ id: "all-1" })]);
      fixture.nativeElement.style.height = "600px";
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const icons = (): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll("[data-testid='row-icon']"));

    it("renders no extra icon when the slot is not provided", async () => {
      await render();

      expect(icons()).toHaveLength(0);
    });

    it("renders the provided component with the row's cipher", async () => {
      rowIcon = TestRowIconComponent;
      TestBed.resetTestingModule();
      await createFixture();
      await render();

      expect(icons().map((icon) => icon.textContent)).toEqual(["all-1"]);
    });
  });

  describe("contributed filter chip", () => {
    const matchesFor = jest.fn();
    const chipFor = (key: string) =>
      fixture.debugElement
        .queryAll(By.directive(FilterMenuComponent))
        .find((chip) => chip.componentInstance.key() === key)?.componentInstance;

    const OPTIONS = [
      { id: "privileged", name: "Privileged", icon: "bwi-lock" as const },
      { id: "pending", name: "Pending approval", icon: "bwi-lock" as const },
    ];

    async function provideFilter() {
      matchesFor.mockImplementation(() => contributedMatches$.asObservable());
      itemFilter = {
        key: FILTER_KEY,
        label: "Controlled access",
        icon: "bwi-lock-encrypted",
        options$: contributedOptions$.asObservable(),
        matches$: matchesFor,
      };
      contributedOptions$.next(OPTIONS);
      // The component reads the provider at construction, and the module caches it.
      TestBed.resetTestingModule();
      return createFixture();
    }

    const rowFor = (id: string) => makeRow("allItems", { id });

    it("is absent when the seam is not provided", () => {
      fixture.detectChanges();

      expect(chipFor(FILTER_KEY)).toBeUndefined();
      expect(component["filterPredicate"](rowFor("a"), { [FILTER_KEY]: ["pending"] })).toBe(true);
    });

    it("throws in dev mode when the provider's key matches a built-in chip key", async () => {
      itemFilter = {
        key: "folder",
        label: "Clash",
        options$: contributedOptions$.asObservable(),
        matches$: matchesFor,
      };
      TestBed.resetTestingModule();

      await expect(createFixture()).rejects.toThrow(
        'VAULT_ITEM_FILTER key "folder" matches a built-in popup filter key.',
      );
    });

    it("is absent while the provider offers no options, and reads no matches", async () => {
      await provideFilter();
      contributedOptions$.next([]);
      fixture.detectChanges();

      expect(chipFor(FILTER_KEY)).toBeUndefined();
      expect(matchesFor).not.toHaveBeenCalled();
    });

    it("renders a multi-select chip with the provider's label and icon", async () => {
      await provideFilter();
      fixture.detectChanges();

      const chip = chipFor(FILTER_KEY) as FilterMenuComponent;
      expect(chip).toBeDefined();
      expect(chip.placeholderText()).toBe("Controlled access");
      expect(chip.icon()).toBe("bwi-lock-encrypted");
      expect(chip.multiple()).toBe(true);
      expect((chip["allOptions"]() as FilterOptionRow[]).map((o) => o.value())).toEqual([
        "privileged",
        "pending",
      ]);
    });

    it("reads matches off the unsearched list", async () => {
      const gated = makeCipher({ id: "a" });
      await provideFilter();
      activeCiphers$.next([gated]);
      fixture.detectChanges();

      expect(matchesFor).toHaveBeenCalledWith([gated]);
    });

    it("counts each option from the matches once they land, and not before", async () => {
      await provideFilter();
      filteredCiphers$.next([makeCipher({ id: "a" }), makeCipher({ id: "b" })]);
      fixture.nativeElement.style.height = "600px";
      fixture.detectChanges();
      const counts = () =>
        (chipFor(FILTER_KEY)["allOptions"]() as FilterOptionRow[]).map((o) => o.count());

      expect(counts()).toEqual([undefined, undefined]);

      contributedMatches$.next(
        new Map([
          ["privileged", new Set(["a" as CipherId, "b" as CipherId])],
          ["pending", new Set(["b" as CipherId])],
        ]),
      );
      fixture.detectChanges();

      expect(counts()).toEqual([2, 1]);
    });

    describe("predicate", () => {
      beforeEach(async () => {
        await provideFilter();
        fixture.detectChanges();
      });

      it("passes every row until the matches land", () => {
        expect(component["filterPredicate"](rowFor("a"), { [FILTER_KEY]: ["pending"] })).toBe(true);
      });

      it("keeps a row in any selected option and drops the rest", () => {
        contributedMatches$.next(
          new Map([
            ["privileged", new Set(["a" as CipherId])],
            ["pending", new Set(["b" as CipherId])],
          ]),
        );
        const pass = (id: string, selected: string[]) =>
          component["filterPredicate"](rowFor(id), { [FILTER_KEY]: selected });

        expect(pass("a", ["pending"])).toBe(false);
        expect(pass("b", ["pending"])).toBe(true);
        expect(pass("a", ["pending", "privileged"])).toBe(true);
        expect(pass("c", ["pending", "privileged"])).toBe(false);
        expect(pass("c", [])).toBe(true);
      });

      it("passes every row for an option the provider does not offer", () => {
        contributedMatches$.next(new Map([["pending", new Set<CipherId>()]]));

        expect(component["filterPredicate"](rowFor("a"), { [FILTER_KEY]: ["old-link"] })).toBe(
          true,
        );
      });

      it("ANDs with the other chips", () => {
        contributedMatches$.next(new Map([["pending", new Set(["a" as CipherId])]]));

        expect(
          component["filterPredicate"](rowFor("a"), {
            [FILTER_KEY]: ["pending"],
            cipherType: CipherType.Card,
          }),
        ).toBe(false);
      });

      it("lets the empty state see a selection as a filter", () => {
        (component as any).tableEl = () => ({
          filterValues: () => ({ [FILTER_KEY]: ["pending"] }),
        });

        expect(component["emptyStateFilterValues"]()).toMatchObject({
          [FILTER_KEY]: ["pending"],
        });
      });
    });

    describe("restoring a cached selection", () => {
      it("seeds the chip from the selection cached under its key", async () => {
        vaultPopupListTableFiltersService.restoreFilters$.mockReturnValue(
          of({ contributed: { [FILTER_KEY]: ["pending"], other: ["x"] } }),
        );
        await provideFilter();

        expect(component["filtersToRestore"]()).toEqual({ [FILTER_KEY]: ["pending"] });
      });

      it("drops it when the seam is not provided", async () => {
        vaultPopupListTableFiltersService.restoreFilters$.mockReturnValue(
          of({ contributed: { [FILTER_KEY]: ["pending"] }, cipherType: CipherType.Login }),
        );
        TestBed.resetTestingModule();
        await createFixture();

        expect(component["filtersToRestore"]()).toEqual({ cipherType: CipherType.Login });
      });
    });
  });

  describe("group predicates", () => {
    it("isAutofill returns true only for autofill-tagged rows", () => {
      const row = makeRow("autofill");
      expect(component["isAutofill"](row)).toBe(true);
      expect(component["isFavorites"](row)).toBe(false);
      expect(component["isAllItems"](row)).toBe(false);
    });

    it("isFavorites returns true only for favorites-tagged rows", () => {
      const row = makeRow("favorites");
      expect(component["isAutofill"](row)).toBe(false);
      expect(component["isFavorites"](row)).toBe(true);
      expect(component["isAllItems"](row)).toBe(false);
    });

    it("isAllItems returns true only for allItems-tagged rows", () => {
      const row = makeRow("allItems");
      expect(component["isAutofill"](row)).toBe(false);
      expect(component["isFavorites"](row)).toBe(false);
      expect(component["isAllItems"](row)).toBe(true);
    });
  });

  describe("type subgroup predicates", () => {
    it("isCard returns true for Card ciphers", () => {
      const row = makeRow("autofill", { type: CipherType.Card });
      expect(component["isCard"](row)).toBe(true);
      expect(component["isIdentity"](row)).toBe(false);
    });

    it("isIdentity returns true for Identity ciphers", () => {
      const row = makeRow("autofill", { type: CipherType.Identity });
      expect(component["isCard"](row)).toBe(false);
      expect(component["isIdentity"](row)).toBe(true);
    });
  });

  describe("passkey row icon", () => {
    const render = async (ciphers: PopupCipherViewLike[]) => {
      filteredCiphers$.next(ciphers);
      fixture.nativeElement.style.height = "600px";
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const passkeyIcons = (): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll("bit-icon[name='bwi-passkey']"));

    it("shows for a CipherView login with a passkey", async () => {
      await render([makePasskeyCipher({ id: "a" })]);

      expect(passkeyIcons()).toHaveLength(1);
      expect(passkeyIcons()[0].getAttribute("title")).toBe("typePasskey");
    });

    it("shows for a CipherListView login with a passkey", async () => {
      await render([
        makeCipher({
          id: "a",
          type: { login: { fido2Credentials: [{}], uris: [] } },
          attachments: 0,
        } as unknown as Partial<PopupCipherViewLike>),
      ]);

      expect(passkeyIcons()).toHaveLength(1);
    });

    it("is absent for a login without a passkey", async () => {
      await render([makeCipher({ id: "a" })]);

      expect(passkeyIcons()).toHaveLength(0);
    });

    it("sits between the organization icon and the attachment icon", async () => {
      await render([
        makePasskeyCipher({
          id: "a",
          organizationId: "org-1",
          organization: { productTierType: 0 } as Organization,
          hasAttachments: true,
        } as Partial<PopupCipherViewLike>),
      ]);

      const nameRow = (fixture.nativeElement as HTMLElement).querySelector(
        "[data-testid='item-name']",
      )!.parentElement!;
      const order = Array.from(nameRow.querySelectorAll("[apporgicon], bit-icon")).map((icon) =>
        icon.tagName === "I" ? "organization" : icon.getAttribute("name"),
      );
      expect(order).toEqual(["organization", "bwi-passkey", "bwi-paperclip"]);
    });
  });

  describe("Passkeys chip", () => {
    const chipFor = (key: string) =>
      fixture.debugElement
        .queryAll(By.directive(FilterMenuComponent))
        .find((chip) => chip.componentInstance.key() === key)?.componentInstance as
        FilterMenuComponent | undefined;
    const passes = (row: any, values: Record<string, unknown>) =>
      component["filterPredicate"](row, values);

    const login = makeRow("allItems", { id: "login" });
    const passkey = {
      cipher: makePasskeyCipher({ id: "passkey" }),
      _section: "allItems",
      actions: {},
    } as any;
    const card = makeRow("allItems", { id: "card", type: CipherType.Card });

    beforeEach(() => {
      fixture.detectChanges();
    });

    it("is a single-select chip reading Passkeys: Any, with the passkey icon", () => {
      const chip = chipFor("passkey")!;

      expect(chip.placeholderText()).toBe("passkeys");
      expect(chip.unsetLabel()).toBe("any");
      expect(chip.icon()).toBe("bwi-passkey");
      expect(chip.multiple()).toBe(false);
      expect(chip.value()).toBeFalsy();
    });

    it("offers Has passkey and No passkey", () => {
      const options = chipFor("passkey")!["allOptions"]() as FilterOptionRow[];

      expect(options.map((option) => option.value())).toEqual([
        PASSKEY_FILTER.has,
        PASSKEY_FILTER.none,
      ]);
      expect(options.map((option) => option.label())).toEqual(["hasPasskey", "noPasskey"]);
    });

    it("is always shown and enabled, even with no logins", () => {
      filteredCiphers$.next([makeCipher({ id: "card", type: CipherType.Card })]);
      fixture.detectChanges();

      expect(chipFor("passkey")).toBeDefined();
      expect(chipFor("passkey")!["disabled"]()).toBe(false);
    });

    describe("option counts", () => {
      // A favorite is listed in both the favorites and the all-items sections.
      beforeEach(() => {
        const favorite = makePasskeyCipher({ id: "favorite", favorite: true });
        cipherTypes$.next([
          { value: CipherType.Login, label: "Login" },
          { value: CipherType.Card, label: "Card" },
        ]);
        favoriteCiphers$.next([favorite]);
        filteredCiphers$.next([
          favorite,
          makePasskeyCipher({ id: "passkey" }),
          makeCipher({ id: "login" }),
          makeCipher({
            id: "card",
            type: CipherType.Card,
            card: {},
          } as Partial<PopupCipherViewLike>),
        ]);
        fixture.nativeElement.style.height = "600px";
        fixture.detectChanges();
      });

      const passkeyCounts = () =>
        Object.fromEntries(
          [...chipFor("passkey")!.optionCounts().entries()].map(([option, count]) => [
            option.value(),
            count,
          ]),
        );

      it("counts each cipher once, however many sections list it", () => {
        expect(passkeyCounts()).toEqual({ [PASSKEY_FILTER.has]: 2, [PASSKEY_FILTER.none]: 1 });
      });

      it("counts against the other chips", () => {
        chipFor("cipherType")!.setValue(CipherType.Card);
        fixture.detectChanges();

        expect(passkeyCounts()).toEqual({ [PASSKEY_FILTER.has]: 0, [PASSKEY_FILTER.none]: 0 });
      });
    });

    it("sits right after the Type chip", () => {
      const keys = fixture.debugElement
        .queryAll(By.directive(FilterMenuComponent))
        .map((chip) => (chip.componentInstance as FilterMenuComponent).key());

      expect(keys.slice(0, 2)).toEqual(["cipherType", "passkey"]);
    });

    it("passes every row when unset", () => {
      expect([login, passkey, card].map((row) => passes(row, {}))).toEqual([true, true, true]);
      expect([login, passkey, card].map((row) => passes(row, { passkey: null }))).toEqual([
        true,
        true,
        true,
      ]);
    });

    it("passes only logins with a passkey for Has passkey", () => {
      expect(
        [login, passkey, card].map((row) => passes(row, { passkey: PASSKEY_FILTER.has })),
      ).toEqual([false, true, false]);
    });

    it("passes only logins without a passkey for No passkey", () => {
      expect(
        [login, passkey, card].map((row) => passes(row, { passkey: PASSKEY_FILTER.none })),
      ).toEqual([true, false, false]);
    });

    it("ANDs with Type, so Type: Card with Has passkey passes nothing", () => {
      expect(
        [login, passkey, card].map((row) =>
          passes(row, { cipherType: CipherType.Card, passkey: PASSKEY_FILTER.has }),
        ),
      ).toEqual([false, false, false]);
    });

    it("keeps its selection when Type changes", () => {
      cipherTypes$.next([
        { value: CipherType.Login, label: "Login" },
        { value: CipherType.Card, label: "Card" },
      ]);
      fixture.detectChanges();

      chipFor("passkey")!.setValue(PASSKEY_FILTER.has);
      chipFor("cipherType")!.setValue(CipherType.Card);
      chipFor("cipherType")!.setValue(CipherType.Login);
      fixture.detectChanges();

      expect(chipFor("passkey")!.value()).toBe(PASSKEY_FILTER.has);
      expect(component["tableEl"]()!.filterValues()).toMatchObject({
        cipherType: CipherType.Login,
        passkey: PASSKEY_FILTER.has,
      });
    });

    it("hands its selection to the empty state", () => {
      (component as any).tableEl = () => ({
        filterValues: () => ({ passkey: PASSKEY_FILTER.none }),
      });

      expect(component["emptyStateFilterValues"]()).toMatchObject({
        passkey: PASSKEY_FILTER.none,
      });
    });

    it("leaves the empty state's passkey unset while the chip reads Any", () => {
      (component as any).tableEl = () => ({
        filterValues: () => ({ passkey: null as string | null }),
      });

      expect(component["emptyStateFilterValues"]().passkey).toBeUndefined();
    });

    it("reserves its key from contributed filters", async () => {
      itemFilter = {
        key: "passkey",
        label: "Clash",
        options$: of([]),
        matches$: () => of(new Map()),
      };
      TestBed.resetTestingModule();

      await expect(createFixture()).rejects.toThrow(
        'VAULT_ITEM_FILTER key "passkey" matches a built-in popup filter key.',
      );
    });
  });

  describe("filter chips", () => {
    const chipFor = (key: string) =>
      fixture.debugElement
        .queryAll(By.directive(FilterMenuComponent))
        .find((chip) => chip.componentInstance.key() === key)?.componentInstance;

    it("renders a chip per filter, omitting those whose options are empty", () => {
      cipherTypes$.next([{ value: CipherType.Login, label: "Login" }]);
      fixture.detectChanges();

      // Type is unconditional; the other three are hidden while their option streams are empty.
      expect(chipFor("cipherType")).toBeDefined();
      expect(chipFor("organization")).toBeUndefined();
      expect(chipFor("collection")).toBeUndefined();
      expect(chipFor("folder")).toBeUndefined();

      organizations$.next([{ value: { id: "org-1" } as Organization, label: "Org 1" }]);
      fixture.detectChanges();

      expect(chipFor("organization")).toBeDefined();
    });

    it("binds the no-folder option to the NO_FOLDER sentinel, not the placeholder's empty id, so it matches unfiled items", () => {
      const noFolder = { id: "", name: "itemsWithNoFolder" } as FolderView;
      folders$.next([{ value: noFolder, label: "itemsWithNoFolder" }]);
      filteredCiphers$.next([makeCipher({ id: "unfiled-1" })]);
      fixture.nativeElement.style.height = "600px";
      fixture.detectChanges();

      const folderMenu = chipFor("folder") as FilterMenuComponent;
      const noFolderOption = (folderMenu["allOptions"]() as FilterOptionRow[]).find(
        (o) => o.value() === NO_FOLDER,
      );

      expect(noFolderOption?.value()).toBe(NO_FOLDER);
      expect(noFolderOption?.count()).toBe(1);
    });

    it("counts each folder with its subtree, against the other chips", () => {
      const parent = { id: "f-1", name: "Parent" } as FolderView;
      const child = { id: "f-2", name: "Parent/Child" } as FolderView;
      cipherTypes$.next([
        { value: CipherType.Login, label: "Login" },
        { value: CipherType.Card, label: "Card" },
      ]);
      folders$.next([
        { value: parent, label: "Parent", children: [{ value: child, label: "Child" }] },
      ]);
      filteredCiphers$.next([
        makeCipher({ id: "a", folderId: "f-1" }),
        makeCipher({ id: "b", folderId: "f-2" }),
        makeCipher({ id: "c", folderId: "f-2", type: CipherType.Card }),
        makeCipher({ id: "d" }),
      ]);
      fixture.nativeElement.style.height = "600px";
      fixture.detectChanges();
      const folderCounts = () =>
        Object.fromEntries(
          ((chipFor("folder") as FilterMenuComponent)["allOptions"]() as FilterOptionRow[]).map(
            (option) => [option.value(), option.count()],
          ),
        );

      expect(folderCounts()).toEqual({ "f-1": 3, "f-2": 2 });

      (chipFor("cipherType") as FilterMenuComponent).setValue(CipherType.Login);
      fixture.detectChanges();

      expect(folderCounts()).toEqual({ "f-1": 2, "f-2": 1 });
    });

    it("flattens nested folder options into one option per node", () => {
      const parent = { id: "f-1", name: "Parent" } as FolderView;
      const child = { id: "f-2", name: "Parent/Child" } as FolderView;
      folders$.next([
        { value: parent, label: "Parent", children: [{ value: child, label: "Child" }] },
      ]);
      fixture.detectChanges();

      expect(component["folderOptions"]().map((o) => o.value)).toEqual([parent, child]);
    });

    it("keeps each nested option's own label, which may repeat across branches", () => {
      // "Work/Personal" and "Home/Personal" both nest to a node labeled "Personal"; options are
      // tracked by id, so the repeat is expected rather than a defect.
      folders$.next([
        {
          value: { id: "f-1", name: "Work" } as FolderView,
          label: "Work",
          children: [
            { value: { id: "f-2", name: "Work/Personal" } as FolderView, label: "Personal" },
          ],
        },
        {
          value: { id: "f-3", name: "Home" } as FolderView,
          label: "Home",
          children: [
            { value: { id: "f-4", name: "Home/Personal" } as FolderView, label: "Personal" },
          ],
        },
      ]);
      fixture.detectChanges();

      const options = component["folderOptions"]();
      expect(options.map((o) => o.label)).toEqual(["Work", "Personal", "Home", "Personal"]);
      expect(new Set(options.map((o) => o.value.id)).size).toBe(4);
    });

    describe("collection org grouping", () => {
      const col1 = {
        id: "col-1",
        name: "Alpha",
        organizationId: "org-1",
      } as unknown as CollectionView;
      const col2 = {
        id: "col-2",
        name: "Beta",
        organizationId: "org-1",
      } as unknown as CollectionView;
      const col3 = {
        id: "col-3",
        name: "Gamma",
        organizationId: "org-2",
      } as unknown as CollectionView;

      /**
       * Folders span vaults, so a scoped page keeps only those its own items sit in.
       */
      it("keeps only folders the scoped vault's items are in", () => {
        const ORG_ID = "11111111-1111-4111-8111-111111111111";
        activeCiphers$.next([
          makeCipher({ id: "personal", organizationId: null, folderId: "folder-1" }),
          makeCipher({ id: "org", organizationId: ORG_ID, folderId: "folder-2" }),
        ]);
        folders$.next([
          { value: { id: "folder-1", name: "Personal" } as FolderView, label: "Personal" },
          { value: { id: "folder-2", name: "Work" } as FolderView, label: "Work" },
        ]);
        listTableSvc.setScope({ type: VaultScopeType.MyVault });
        fixture.detectChanges();

        expect(component["folderOptions"]().map((o: any) => o.label)).toEqual(["Personal"]);
      });

      /**
       * Options describe what the vault holds; one that vanished mid-search could not widen it.
       */
      it("keeps its options while a search narrows the rows", () => {
        activeCiphers$.next([
          makeCipher({ id: "personal", organizationId: null, folderId: "folder-1" }),
        ]);
        // The rendered rows are search-filtered; the chip's options are not.
        filteredCiphers$.next([]);
        folders$.next([
          { value: { id: "folder-1", name: "Personal" } as FolderView, label: "Personal" },
        ]);
        listTableSvc.setScope({ type: VaultScopeType.MyVault });
        fixture.detectChanges();

        expect(component["folderOptions"]().map((o: any) => o.label)).toEqual(["Personal"]);
      });

      it("keeps every folder when unscoped", () => {
        activeCiphers$.next([
          makeCipher({ id: "personal", organizationId: null, folderId: "folder-1" }),
          makeCipher({ id: "org", organizationId: "org-1", folderId: "folder-2" }),
        ]);
        folders$.next([
          { value: { id: "folder-1", name: "Personal" } as FolderView, label: "Personal" },
          { value: { id: "folder-2", name: "Work" } as FolderView, label: "Work" },
        ]);
        listTableSvc.setScope(null);
        fixture.detectChanges();

        expect(component["folderOptions"]().map((o: any) => o.label)).toEqual(["Personal", "Work"]);
      });

      /**
       * The vault chip is gone under a scope, so the filter service hands back every organization's.
       */
      it("keeps only the scoped organization's shared folders", () => {
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col3, label: "Gamma" },
        ]);
        listTableSvc.setScope({
          type: VaultScopeType.Organization,
          organizationId: "org-1" as OrganizationId,
        });
        fixture.detectChanges();

        expect(component["collectionOptions"]().map((o: any) => o.label)).toEqual(["Alpha"]);
      });

      /** A personal vault owns no shared folders, so the chip empties and hides. */
      it("drops every shared folder under a personal-vault scope", () => {
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col3, label: "Gamma" },
        ]);
        listTableSvc.setScope({ type: VaultScopeType.MyVault });
        fixture.detectChanges();

        expect(component["collectionOptions"]()).toEqual([]);
      });

      /** The folder chip's options arrive after `restoreFilters$` resolves, so it seeded late. */
      it("seeds a chip that registers after the cache resolves", async () => {
        vaultPopupListTableFiltersService.restoreFilters$.mockReturnValue(
          of({ folder: ["folder-1"] }),
        );

        const late = TestBed.createComponent(VaultPopupListTableComponent);
        late.detectChanges();
        await late.whenStable();

        // The folder chip's options arrive only now.
        folders$.next([{ value: { id: "folder-1", name: "Work" }, label: "Work" } as any]);
        late.detectChanges();
        await late.whenStable();

        const folder = late.componentInstance["tableEl"]()!
          .filterControls()
          .find((c: any) => c.key() === "folder");

        expect(folder).toBeDefined();
        expect(folder!.value()).toEqual(["folder-1"]);

        late.destroy();
      });

      /** The table reports its empty selection on mount, which would overwrite the cached one. */
      it("doesn't save the mount-time selection before the cache has resolved", async () => {
        const pending = new Subject<object>();
        vaultPopupListTableFiltersService.restoreFilters$.mockReturnValue(pending);
        vaultPopupListTableFiltersService.saveFilters.mockClear();

        const early = TestBed.createComponent(VaultPopupListTableComponent);
        early.detectChanges();
        await early.whenStable();
        folders$.next([{ value: { id: "folder-1", name: "Work" }, label: "Work" } as any]);
        early.detectChanges();
        await early.whenStable();

        expect(vaultPopupListTableFiltersService.saveFilters).not.toHaveBeenCalled();

        vaultPopupListTableFiltersService.restoreFilters$.mockReturnValue(of({}));
        early.destroy();
      });

      it("keeps every organization's shared folders when unscoped", () => {
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col3, label: "Gamma" },
        ]);
        listTableSvc.setScope(null);
        fixture.detectChanges();

        expect(component["collectionOptions"]().map((o: any) => o.label)).toEqual([
          "Alpha",
          "Gamma",
        ]);
      });

      it("does not group when all collections belong to one organization", () => {
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col2, label: "Beta" },
        ]);
        fixture.detectChanges();

        expect(component["groupCollectionsByOrg"]()).toBe(false);
      });

      it("groups when collections belong to multiple organizations", () => {
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col3, label: "Gamma" },
        ]);
        fixture.detectChanges();

        expect(component["groupCollectionsByOrg"]()).toBe(true);
      });

      it("places each collection under its owning organization", () => {
        organizationNames$.next(
          new Map([
            ["org-1", "Acme"],
            ["org-2", "Zeta"],
          ]),
        );
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col3, label: "Gamma" },
        ]);
        fixture.detectChanges();

        const groups = component["collectionsByOrg"]();
        expect(groups).toHaveLength(2);
        expect(groups[0]).toMatchObject({ name: "Acme", collections: [{ value: col1 }] });
        expect(groups[1]).toMatchObject({ name: "Zeta", collections: [{ value: col3 }] });
      });

      it("sorts groups alphabetically by organization name", () => {
        organizationNames$.next(
          new Map([
            ["org-2", "Zeta"],
            ["org-1", "Acme"],
          ]),
        );
        collections$.next([
          { value: col3, label: "Gamma" },
          { value: col1, label: "Alpha" },
        ]);
        fixture.detectChanges();

        expect(component["collectionsByOrg"]().map((g) => g.name)).toEqual(["Acme", "Zeta"]);
      });

      it("labels a suspended organization's group, which the filter options omit", () => {
        // `organizations$` drops suspended orgs so they aren't offered as a filter option, but
        // their collections are still listed — the name has to come from the membership instead.
        organizations$.next([{ value: { id: "org-1" } as Organization, label: "Acme" }]);
        organizationNames$.next(
          new Map([
            ["org-1", "Acme"],
            ["org-2", "Suspended Co"],
          ]),
        );
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col3, label: "Gamma" },
        ]);
        fixture.detectChanges();

        expect(component["collectionsByOrg"]().map((g) => g.name)).toEqual([
          "Acme",
          "Suspended Co",
        ]);
      });

      it("falls back to the generic organization label when the name is unknown", () => {
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col3, label: "Gamma" },
        ]);
        fixture.detectChanges();

        expect(component["collectionsByOrg"]().map((g) => g.name)).toEqual([
          "organization",
          "organization",
        ]);
      });

      it("renders a flat option list when there is only one organization", () => {
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col2, label: "Beta" },
        ]);
        fixture.detectChanges();

        expect(fixture.debugElement.queryAll(By.directive(FilterSectionComponent))).toHaveLength(0);
      });

      it("renders one collapsible section per organization when there are multiple", () => {
        organizations$.next([
          { value: { id: "org-1" } as Organization, label: "Acme" },
          { value: { id: "org-2" } as Organization, label: "Zeta" },
        ]);
        collections$.next([
          { value: col1, label: "Alpha" },
          { value: col3, label: "Gamma" },
        ]);
        fixture.detectChanges();

        expect(fixture.debugElement.queryAll(By.directive(FilterSectionComponent))).toHaveLength(2);
      });
    });

    describe("nesting collections and folders", () => {
      /** An option by value, read from any chip's own option tree — plain rows, never stamped
       * as `bit-filter-option` components. */
      function findOption(value: unknown): FilterOptionRow {
        const menus = fixture.debugElement
          .queryAll(By.directive(FilterMenuComponent))
          .map((el) => el.componentInstance as FilterMenuComponent);
        for (const menu of menus) {
          const option = (menu["allOptions"]() as FilterOptionRow[]).find(
            (o) => o.value() === value,
          );
          if (option) {
            return option;
          }
        }
        throw new Error(`No option found for value ${JSON.stringify(value)}`);
      }

      // The service builds `children` itself (`getAllNested`/`getAllFoldersNested`), truncating
      // each nested node's own name/label down to its own path segment along the way — these
      // fixtures mirror that shape rather than a flat, still-fully-pathed list.

      it("nests a rendered collection option under its parent, ungrouped", () => {
        collections$.next([
          {
            value: { id: "col-1", name: "Engineering" } as CollectionView,
            label: "Engineering",
            children: [
              {
                value: { id: "col-2", name: "Backend" } as CollectionView,
                label: "Backend",
              },
            ],
          },
        ]);
        fixture.detectChanges();

        expect(component["groupCollectionsByOrg"]()).toBe(false);
        expect(
          findOption("col-1")
            .children()
            .map((c) => c.value()),
        ).toEqual(["col-2"]);
      });

      it("nests a rendered collection option under its bit-filter-section, grouped by organization", () => {
        collections$.next([
          {
            value: { id: "col-1", name: "Engineering", organizationId: "org-1" } as CollectionView,
            label: "Engineering",
            children: [
              {
                value: {
                  id: "col-2",
                  name: "Backend",
                  organizationId: "org-1",
                } as CollectionView,
                label: "Backend",
              },
            ],
          },
          {
            value: { id: "col-3", name: "Gamma", organizationId: "org-2" } as CollectionView,
            label: "Gamma",
          },
        ]);
        fixture.detectChanges();

        expect(component["groupCollectionsByOrg"]()).toBe(true);
        expect(
          findOption("col-1")
            .children()
            .map((c) => c.value()),
        ).toEqual(["col-2"]);
      });

      it("nests a rendered folder option under its parent, leaving 'no folder' unnested", () => {
        folders$.next([
          {
            value: { id: "", name: "itemsWithNoFolder" } as FolderView,
            label: "itemsWithNoFolder",
          },
          {
            value: { id: "f-1", name: "Travel" } as FolderView,
            label: "Travel",
            children: [
              {
                value: { id: "f-2", name: "Flights" } as FolderView,
                label: "Flights",
              },
            ],
          },
        ]);
        fixture.detectChanges();

        expect(findOption(NO_FOLDER).expandable()).toBe(false);
        expect(
          findOption("f-1")
            .children()
            .map((c) => c.value()),
        ).toEqual(["f-2"]);
      });

      it("keeps a folder nested even when it has no directly-scoped items of its own", () => {
        // "Travel" itself has no in-scope cipher, only its child "Flights" does — it must still
        // render (as a pass-through) so "Flights" has somewhere to nest under.
        activeCiphers$.next([
          makeCipher({ id: "flight-1", organizationId: null, folderId: "f-2" }),
        ]);
        folders$.next([
          {
            value: { id: "f-1", name: "Travel" } as FolderView,
            label: "Travel",
            children: [
              {
                value: { id: "f-2", name: "Flights" } as FolderView,
                label: "Flights",
              },
            ],
          },
        ]);
        listTableSvc.setScope({ type: VaultScopeType.MyVault });
        fixture.detectChanges();

        expect(
          findOption("f-1")
            .children()
            .map((c) => c.value()),
        ).toEqual(["f-2"]);
      });
    });
  });

  describe("filter dialog state", () => {
    // `DialogModule` provides its own instance, so spy on the class rather than the TestBed mock.
    let open: jest.SpyInstance;
    const originalResizeObserver = globalThis.ResizeObserver;

    beforeEach(() => {
      open = jest.spyOn(DialogService.prototype, "open");
      // JSDOM has no layout; report a narrow width so the toolbar collapses and opens the restored dialog.
      globalThis.ResizeObserver = class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe(target: Element) {
          const entry = { target, contentRect: { width: 360 } } as unknown as ResizeObserverEntry;
          this.callback([entry], this as unknown as ResizeObserver);
        }
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    });
    afterEach(() => {
      open.mockRestore();
      globalThis.ResizeObserver = originalResizeObserver;
    });

    it("doesn't reopen a closed dialog when the vault page is recreated", async () => {
      // The popup opened with the dialog left open, and the snapshot keeps saying so.
      viewCacheSnapshot["vault-filter-dialog-open"] = true;
      vaultPopupListTableFiltersService.filterDialogOpen.set(true);

      const first = TestBed.createComponent(VaultPopupListTableComponent);
      first.autoDetectChanges();
      await first.whenStable();
      expect(open).toHaveBeenCalledTimes(1);

      open.mock.results[0].value.close();
      first.destroy();

      // Navigating back rebuilds the page: `NoRouteReuseStrategy` never reuses it.
      const second = TestBed.createComponent(VaultPopupListTableComponent);
      second.autoDetectChanges();
      await second.whenStable();
      expect(open).toHaveBeenCalledTimes(1);
    });

    it("opens the dialog for the tour without caching it as left open", async () => {
      tourFilterDialogOpen.set(true);

      const page = TestBed.createComponent(VaultPopupListTableComponent);
      page.autoDetectChanges();
      await page.whenStable();

      expect(open).toHaveBeenCalledTimes(1);
      expect(vaultPopupListTableFiltersService.filterDialogOpen()).toBe(false);
    });

    it("releases the tour's hold when the user closes the dialog", async () => {
      tourFilterDialogOpen.set(true);

      const page = TestBed.createComponent(VaultPopupListTableComponent);
      page.autoDetectChanges();
      await page.whenStable();
      open.mock.results[0].value.close();
      await page.whenStable();

      expect(tourFilterDialogOpen()).toBe(false);
      expect(vaultPopupListTableFiltersService.filterDialogOpen()).toBe(false);
    });
  });

  describe("clearFilters", () => {
    const makeControl = (key: string) => ({ key: () => key, setValue: jest.fn() });

    beforeEach(() => {
      fixture.detectChanges();
    });

    it("calls setValue(undefined) on every non-search filter control", () => {
      const cipherType = makeControl("cipherType");
      const organization = makeControl("organization");
      (component as any).tableEl = () => ({ filterControls: () => [cipherType, organization] });

      component.clearFilters();

      expect(cipherType.setValue).toHaveBeenCalledWith(undefined);
      expect(organization.setValue).toHaveBeenCalledWith(undefined);
    });

    it("does not call setValue on the search filter control", () => {
      const search = makeControl("search");
      const cipherType = makeControl("cipherType");
      (component as any).tableEl = () => ({ filterControls: () => [search, cipherType] });

      component.clearFilters();

      expect(search.setValue).not.toHaveBeenCalled();
    });
  });

  describe("search", () => {
    it("syncs searchText from the search text already applied to the vault", () => {
      searchText.set("synced text");
      fixture.detectChanges();

      expect(component["searchText"]).toBe("synced text");
    });

    /** A vault switch rebuilds the page, which must not keep the previous vault's text. */
    it("clears the input when the vault in view has no search text", () => {
      searchText.set("synced text");
      fixture.detectChanges();

      searchText.set("");
      fixture.detectChanges();

      expect(component["searchText"]).toBe("");
    });

    it("applies the search filter (debounced) when the search text changes", fakeAsync(() => {
      component["searchText"] = "foo";
      component.onSearchTextChanged();
      tick(SearchTextDebounceInterval);

      expect(vaultPopupItemsService.applyScopedFilter).toHaveBeenCalledWith("foo");
    }));
  });

  describe("loading state", () => {
    it("reflects loading$ from vaultPopupLoadingService", () => {
      loading$.next(true);
      fixture.detectChanges();

      expect(component["loading"]()).toBe(true);
    });

    it("reflects non-loading state", () => {
      loading$.next(false);
      fixture.detectChanges();

      expect(component["loading"]()).toBe(false);
    });
  });

  describe("itemHeight", () => {
    it("returns 60 in normal mode", () => {
      compactModeEnabled$.next(false);
      fixture.detectChanges();
      expect(component["itemHeight"]()).toBe(60);
    });

    it("returns 53 in compact mode", () => {
      compactModeEnabled$.next(true);
      fixture.detectChanges();
      expect(component["itemHeight"]()).toBe(53);
    });
  });

  describe("autofill Fill chip", () => {
    const chip = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector("button[bit-chip-action]");

    const render = async (settingFlagOn: boolean, clickToAutofill: boolean) => {
      configService.getFeatureFlag$.mockReturnValue(of(settingFlagOn));
      clickItemsToAutofillVaultView$.next(clickToAutofill);
      TestBed.resetTestingModule();
      await createFixture();
      autoFillCiphers$.next([makeCipher({ id: "auto-1", name: "Autofill item" })]);
      filteredCiphers$.next([makeCipher({ id: "auto-1", name: "Autofill item" })]);
      fixture.nativeElement.style.height = "600px";
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it("shows the chip, and the chip fills, when the flag is on and click-to-autofill is off", async () => {
      await render(true, false);

      expect(chip()).not.toBeNull();
      expect(chip()?.getAttribute("aria-label")).toBe("autofillTitle");
      const doAutofill = jest
        .spyOn(component["listTableService"], "doAutofill")
        .mockResolvedValue();
      chip()?.click();
      expect(doAutofill).toHaveBeenCalled();
    });

    it("shows no chip when click-to-autofill is on", async () => {
      await render(true, true);

      expect(chip()).toBeNull();
    });

    it("shows no chip when the flag is off, whatever the stored setting", async () => {
      await render(false, false);

      expect(chip()).toBeNull();
    });
  });

  describe("onCipherSelect", () => {
    it("autofills rows whose resolved action is fill-on-click", () => {
      const doAutofill = jest
        .spyOn(component["listTableService"], "doAutofill")
        .mockResolvedValue();
      const viewCipher = jest
        .spyOn(component["listTableService"], "viewCipher")
        .mockResolvedValue();

      const row = { cipher: makeCipher(), actions: { primaryAutofill: true } } as any;
      void component.onCipherSelect(row);

      expect(doAutofill).toHaveBeenCalledWith(row.cipher);
      expect(viewCipher).not.toHaveBeenCalled();
    });

    it("navigates to view for rows whose resolved action is view-on-click", () => {
      const doAutofill = jest
        .spyOn(component["listTableService"], "doAutofill")
        .mockResolvedValue();
      const viewCipher = jest
        .spyOn(component["listTableService"], "viewCipher")
        .mockResolvedValue();

      const row = { cipher: makeCipher(), actions: { primaryAutofill: false } } as any;
      void component.onCipherSelect(row);

      expect(viewCipher).toHaveBeenCalledWith(row.cipher);
      expect(doAutofill).not.toHaveBeenCalled();
    });
  });

  describe("navigateToImport", () => {
    it("navigates to the internal import route when the import upgrade flag is off", async () => {
      configService.getFeatureFlag.mockResolvedValue(false);

      await component.navigateToImport();

      expect(router.navigate).toHaveBeenCalledWith(["/import"]);
      expect(importUpgradeNavigationService.openImportSourceSelectTab).not.toHaveBeenCalled();
    });

    it("opens the import picker's own extension tab immediately, with no confirmation, when the import upgrade flag is on", async () => {
      configService.getFeatureFlag.mockResolvedValue(true);

      await component.navigateToImport();

      expect(importUpgradeNavigationService.openImportSourceSelectTab).toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalledWith(["/import"]);
    });
  });
});
