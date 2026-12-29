import {
  ChangeDetectionStrategy,
  Component,
  computed,
  importProvidersFrom,
  inject,
  OnDestroy,
  provideEnvironmentInitializer,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router, RouterModule, RouterOutlet } from "@angular/router";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import {
  BehaviorSubject,
  combineLatest,
  defer,
  distinctUntilChanged,
  filter,
  map,
  of,
  startWith,
  timer,
} from "rxjs";
import { expect, userEvent, waitFor } from "storybook/test";

import { CollectionService } from "@bitwarden/admin-console/common";
import { WINDOW } from "@bitwarden/angular/services/injection-tokens";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { OrganizationData } from "@bitwarden/common/admin-console/models/data/organization.data";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { EventCollectionService } from "@bitwarden/common/dirt/event-logs";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CollectionId, OrganizationId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { NoopRevealedCipherService } from "@bitwarden/common/vault/services/noop-revealed-cipher.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import {
  BitwardenIcon,
  CalloutModule,
  ChipFilterOption,
  CompactModeService,
  DialogService,
  I18nMockService,
  ScrollLayoutService,
  ToastService,
} from "@bitwarden/components";
import { ConsoleLogService, LogService } from "@bitwarden/logging";
import { StateProvider } from "@bitwarden/state";
import { ShareLinkService } from "@bitwarden/tools-share";
import {
  CoachmarkService,
  MY_VAULT,
  orgIconTile,
  PasswordRepromptService,
  personalIconTile,
  VAULT_BASE_ROUTE,
  VaultCopyButtonsService,
  VaultNavItemType,
  VaultNavService,
  type VaultScope,
  VaultScopeType,
  VaultsNavViewModel,
} from "@bitwarden/vault";

import { PopupWidthOptions } from "../../../../../platform/browser/browser-popup-utils";
import { PopupHeaderComponent } from "../../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../../platform/popup/layout/popup-page.component";
import { PopupRouterCacheService } from "../../../../../platform/popup/view-cache/popup-router-cache.service";
import { VaultPopupAutofillService } from "../../../services/vault-popup-autofill.service";
import { VaultPopupItemsService } from "../../../services/vault-popup-items.service";
import { VaultPopupListFiltersService } from "../../../services/vault-popup-list-filters.service";
import { VaultPopupListTableFiltersService } from "../../../services/vault-popup-list-table-filters.service";
import {
  VaultPopupListTableService,
  VaultSection,
} from "../../../services/vault-popup-list-table.service";
import { VaultPopupLoadingService } from "../../../services/vault-popup-loading.service";
import { VaultPopupScrollPositionService } from "../../../services/vault-popup-scroll-position.service";
import { VaultPopupSectionService } from "../../../services/vault-popup-section.service";
import { VaultPopupTourService } from "../../../services/vault-popup-tour.service";
import { VaultQuickFilterSettingsService } from "../../../services/vault-quick-filter-settings.service";
import { PopupCipherViewLike } from "../../../views/popup-cipher.view";

import { VaultPopupListTableComponent } from "./vault-popup-list-table.component";

function buildTestOrganization(
  def: Partial<Omit<Organization, "permissions" | "id">> & {
    id?: string;
    permissions?: Partial<PermissionsApi>;
  } = {},
): Organization {
  const { permissions, ...rest } = def;
  const org = Object.assign(new Organization(new OrganizationData({} as any, {} as any)), rest);
  org.permissions = Object.assign(new PermissionsApi(), permissions ?? {});
  return org;
}

// Real `CipherView` instances rather than hand-mocked shapes: the row reads derived values (e.g. the
// `subTitle` getter that surfaces a login's username) straight off the model, so building the actual
// class is both simpler than mocking every getter and a truer exercise of the component.

// Fixtures must be deterministic: Storybook snapshots these stories in Chromatic on every PR, so any
// randomness here would diff against its baseline every build and erode the visual-regression signal.
// `pick` rotates through each list in a fixed order — its own cursor per array — so fixtures keep
// their variety without randomness.
const pickCursors = new WeakMap<readonly unknown[], number>();
const pick = <T>(items: readonly T[]): T => {
  const next = pickCursors.get(items) ?? 0;
  pickCursors.set(items, next + 1);
  return items[next % items.length];
};
const sequentialDigits = (length: number): string =>
  Array.from({ length }, (_, i) => String((i + 1) % 10)).join("");

const WEBSITES = [
  { name: "GitHub", uri: "https://github.com" },
  { name: "Google", uri: "https://accounts.google.com" },
  { name: "Bitwarden", uri: "https://vault.bitwarden.com" },
  { name: "Amazon", uri: "https://amazon.com" },
  { name: "Netflix", uri: "https://netflix.com" },
  { name: "Spotify", uri: "https://open.spotify.com" },
  { name: "Reddit", uri: "https://reddit.com" },
  { name: "Dropbox", uri: "https://dropbox.com" },
  { name: "Steam", uri: "https://store.steampowered.com" },
  { name: "Figma", uri: "https://figma.com" },
] as const;
const FIRST_NAMES = [
  "Alex",
  "Jordan",
  "Taylor",
  "Morgan",
  "Casey",
  "Riley",
  "Jamie",
  "Quinn",
] as const;
const LAST_NAMES = [
  "Rivera",
  "Chen",
  "Patel",
  "Okafor",
  "Nguyen",
  "Silva",
  "Haddad",
  "Kim",
] as const;
const EMAIL_DOMAINS = ["gmail.com", "proton.me", "outlook.com", "fastmail.com"] as const;
const CARD_BRANDS = ["Visa", "Mastercard", "American Express", "Discover"] as const;

const makeEmail = (first = pick(FIRST_NAMES), last = pick(LAST_NAMES)): string =>
  `${first}.${last}@${pick(EMAIL_DOMAINS)}`.toLowerCase();

/** A real `CipherView` with a random id, editable and viewable by default. */
const baseCipher = (type: CipherType, name: string): CipherView => {
  const cipher = new CipherView();
  cipher.id = crypto.randomUUID();
  cipher.type = type;
  cipher.name = name;
  cipher.edit = true;
  cipher.viewPassword = true;
  return cipher;
};

const makeLogin = (
  overrides: { name?: string; username?: string; favorite?: boolean } = {},
): CipherView => {
  const site = pick(WEBSITES);
  const cipher = baseCipher(CipherType.Login, overrides.name ?? site.name);
  cipher.favorite = overrides.favorite ?? false;
  // `"username" in overrides` distinguishes "no override" (default email) from an explicit
  // `undefined` (a password-only login, whose subtitle is intentionally blank).
  cipher.login.username = "username" in overrides ? overrides.username : makeEmail();
  const uri = new LoginUriView();
  uri.uri = site.uri;
  cipher.login.uris = [uri];
  return cipher;
};

const makeCard = (): CipherView => {
  const brand = pick(CARD_BRANDS);
  const cipher = baseCipher(CipherType.Card, `${brand} card`);
  cipher.card.brand = brand;
  cipher.card.number = sequentialDigits(16);
  cipher.card.expMonth = "8";
  cipher.card.expYear = "2030";
  return cipher;
};

const makeIdentity = (): CipherView => {
  const first = pick(FIRST_NAMES);
  const last = pick(LAST_NAMES);
  const cipher = baseCipher(CipherType.Identity, `${first} ${last}`);
  cipher.identity.firstName = first;
  cipher.identity.lastName = last;
  cipher.identity.email = makeEmail(first, last);
  return cipher;
};

/** Give the cipher a single attachment so the paperclip icon renders. */
const withAttachment = (cipher: CipherView): CipherView => {
  cipher.attachments = [new AttachmentView()];
  return cipher;
};

/** Tag a cipher as organization-owned and attach the popup's org/collection decorations. */
const inOrganization = (
  cipher: CipherView,
  productTierType: ProductTierType,
  collectionNames: string[],
): PopupCipherViewLike => {
  const organizationId = crypto.randomUUID() as OrganizationId;
  cipher.organizationId = organizationId;
  cipher.collectionIds = collectionNames.map(() => crypto.randomUUID());

  const organization = buildTestOrganization({
    id: organizationId,
    productTierType,
  });

  const collections = collectionNames.map(
    (name, i) =>
      new CollectionView({ id: cipher.collectionIds[i] as CollectionId, organizationId, name }),
  );

  return Object.assign(cipher, { organization, collections }) as PopupCipherViewLike;
};

const AUTOFILL_CIPHERS: PopupCipherViewLike[] = [
  makeLogin(),
  makeLogin(),
  // No username, so its accessible title omits the field (`autofillTitle` vs `autofillTitleWithField`)
  // and its subtitle is blank. The logins above exercise the `*WithField` variants.
  makeLogin({ name: "Password-only Login", username: undefined }),
  // A card and identity so the autofill section's type subgroups (Card / Identity) render.
  makeCard(),
  makeIdentity(),
];

const FAVORITE_CIPHERS: PopupCipherViewLike[] = [makeLogin({ favorite: true })];

const ALL_ITEM_CIPHERS: PopupCipherViewLike[] = [
  makeLogin(),
  makeLogin(),
  makeCard(),
  makeIdentity(),
  // Has an attachment, so the paperclip icon renders with its `attachments` accessible title.
  withAttachment(makeLogin()),
  // In an organization across multiple shared folders: the org icon tooltip reads `nSharedFolders`.
  inOrganization(makeLogin(), ProductTierType.Enterprise, ["Engineering", "Marketing"]),
  // In an organization within a single shared folder: the org icon tooltip reads that folder's name.
  inOrganization(makeLogin(), ProductTierType.Families, ["Engineering"]),
];

type StoryArgs = {
  autoFillCiphers: PopupCipherViewLike[];
  favoriteCiphers: PopupCipherViewLike[];
  filteredCiphers: PopupCipherViewLike[];
  loading: boolean;
  /** When true, the current tab is blocklisted: autofill is disabled and the section is retitled. */
  currentUriIsBlocked?: boolean;
  /** When true, render as if in the sidebar so the autofill section shows the refresh control. */
  inSidebar?: boolean;
  /** Filters to restore into the chips on story load — ids, matching what `restoreFilters$` emits. */
  appliedFilters?: {
    cipherType?: CipherType | null;
    organization?: string[];
    collection?: string[];
    folder?: string[];
  };
  /** Sections rendered collapsed. Defaults to all expanded. */
  collapsedSections?: VaultSection[];
  /** VFO1Foundation flag. Off by default, matching the other flags in this stub. */
  vfo1Enabled?: boolean;
  /** The vault the page is narrowed to. Defaults to All items. */
  scope?: VaultScope;
  collectionOptions?: ChipFilterOption<CollectionView>[];
  organizationOptions?: ChipFilterOption<Organization>[];
  organizationNames?: Map<string, string>;
  folderOptions?: ChipFilterOption<FolderView>[];
  filtersExpanded?: boolean;
  quickFilters?: boolean;
  quickFiltersFlag?: boolean;
};

// Option sets for the toolbar's filter chips. A chip only renders when its stream has entries, so
// these also control which chips appear.
const ORGANIZATION_OPTIONS = [
  {
    value: { id: MY_VAULT, enabled: true } as Organization,
    label: "My vault",
    iconTile: personalIconTile("brand"),
    enabled: true,
  },
  {
    value: { id: "org-engineering", enabled: true } as Organization,
    label: "Acme Co",
    iconTile: orgIconTile(ProductTierType.Enterprise),
  },
];

// The names the collection groups are labeled from, keyed by organization id.
const ORGANIZATION_NAMES = new Map(
  ORGANIZATION_OPTIONS.map((option) => [option.value.id, option.label]),
);

// The account's vaults, which name the scoped vault in the empty state and pluralize its copy.
const NAV_VIEW_MODEL: VaultsNavViewModel = {
  vaults: [
    {
      id: "story-user",
      label: "My vault",
      icon: "bwi-user",
      type: VaultNavItemType.Personal,
      enabled: true,
    },
    {
      id: "org-engineering",
      label: "Acme Co",
      icon: "bwi-business",
      type: VaultNavItemType.Organization,
      enabled: true,
    },
  ],
  organizationDataOwnership: false,
};

const COLLECTION_OPTIONS = [
  { value: { id: "col-eng", name: "Engineering" } as CollectionView, label: "Engineering" },
  { value: { id: "col-mkt", name: "Marketing" } as CollectionView, label: "Marketing" },
];

// A realistically sized set of Acme Co shared folders, for the full vault page.
const SHARED_FOLDER_OPTIONS = [
  "Customer Success",
  "Design",
  "DevOps",
  "Engineering",
  "Executive",
  "Facilities",
  "Finance",
  "Human Resources",
  "IT",
  "Legal",
  "Marketing",
  "Product",
  "Sales",
  "Security",
  "Support",
].map((name) => ({
  value: new CollectionView({
    id: `col-${name.toLowerCase().replace(/ /g, "-")}` as CollectionId,
    organizationId: "org-engineering" as OrganizationId,
    name,
  }),
  label: name,
}));

/** Place a cipher in Acme Co, inside the given shared folders. */
const inSharedFolders = (
  cipher: CipherView,
  folders: typeof SHARED_FOLDER_OPTIONS,
): PopupCipherViewLike => {
  const organization = buildTestOrganization();
  organization.id = "org-engineering" as OrganizationId;
  organization.productTierType = ProductTierType.Enterprise;

  cipher.organizationId = organization.id;
  cipher.collectionIds = folders.map((folder) => folder.value.id);
  const collections = folders.map((folder) => folder.value);
  return Object.assign(cipher, { organization, collections }) as PopupCipherViewLike;
};

// Two logins per shared folder, plus a couple that sit in several at once.
const SHARED_FOLDER_CIPHERS: PopupCipherViewLike[] = [
  ...SHARED_FOLDER_OPTIONS.flatMap((folder) => [
    inSharedFolders(makeLogin(), [folder]),
    inSharedFolders(makeLogin(), [folder]),
  ]),
  inSharedFolders(makeCard(), SHARED_FOLDER_OPTIONS.slice(0, 3)),
  inSharedFolders(makeLogin(), SHARED_FOLDER_OPTIONS.slice(5, 7)),
];

// Nested to exercise the tree flattening: the child renders as its own option, labeled with only
// its trailing segment.
const FOLDER_OPTIONS = [
  {
    value: { id: "folder-work", name: "Work" } as FolderView,
    label: "Work",
    children: [{ value: { id: "folder-work-eu", name: "Work/EU" } as FolderView, label: "EU" }],
  },
  { value: { id: "folder-personal", name: "Personal" } as FolderView, label: "Personal" },
];

const CIPHER_TYPE_OPTIONS = [
  { value: CipherType.Login, label: "Login", icon: "bwi-globe" },
  { value: CipherType.Card, label: "Card", icon: "bwi-credit-card" },
  { value: CipherType.Identity, label: "Identity", icon: "bwi-id-card" },
  { value: CipherType.SecureNote, label: "Note", icon: "bwi-sticky-note" },
] satisfies { value: CipherType; label: string; icon: BitwardenIcon }[];

// Ids derive from names so the fixtures are stable between Chromatic builds.
const LARGE_ORGANIZATIONS = [
  { id: "org-acme", name: "Acme Corp", tier: ProductTierType.Enterprise, enabled: true },
  { id: "org-globex", name: "Globex", tier: ProductTierType.Teams, enabled: true },
  { id: "org-initech", name: "Initech", tier: ProductTierType.Teams, enabled: true },
  { id: "org-hooli", name: "Hooli", tier: ProductTierType.Families, enabled: true },
  { id: "org-umbrella", name: "Umbrella Group", tier: ProductTierType.Enterprise, enabled: false },
];

const LARGE_ORGANIZATION_OPTIONS: ChipFilterOption<Organization>[] = [
  ORGANIZATION_OPTIONS[0],
  ...LARGE_ORGANIZATIONS.map((org) => ({
    value: { id: org.id, name: org.name, enabled: org.enabled } as Organization,
    label: org.name,
    iconTile: orgIconTile(org.tier),
  })),
];

const LARGE_ORGANIZATION_NAMES = new Map(LARGE_ORGANIZATIONS.map((org) => [org.id, org.name]));

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const DEPARTMENTS = ["Engineering", "Marketing", "Finance"];
const TEAMS = ["Platform", "Mobile", "Data"];

const LARGE_SHARED_FOLDERS: ChipFilterOption<CollectionView>[] = LARGE_ORGANIZATIONS.flatMap(
  (org) =>
    DEPARTMENTS.map((department) => {
      const id = `col-${slug(org.name)}-${slug(department)}`;
      return {
        value: new CollectionView({
          id: id as CollectionId,
          organizationId: org.id as OrganizationId,
          name: department,
        }),
        label: department,
        children: TEAMS.map((team) => ({
          value: new CollectionView({
            id: `${id}-${slug(team)}` as CollectionId,
            organizationId: org.id as OrganizationId,
            name: `${department}/${team}`,
          }),
          label: team,
        })),
      };
    }),
);

const FOLDER_GROUPS = [
  "Banking",
  "Clients",
  "Family",
  "Health",
  "Home",
  "Insurance",
  "Projects",
  "Travel",
  "Work",
];
const FOLDER_CHILDREN = ["2023", "2024", "2025", "Archive"];

const LARGE_FOLDERS: ChipFilterOption<FolderView>[] = FOLDER_GROUPS.map((group) => ({
  value: { id: `folder-${slug(group)}`, name: group } as FolderView,
  label: group,
  children: FOLDER_CHILDREN.map((child) => ({
    value: { id: `folder-${slug(group)}-${slug(child)}`, name: `${group}/${child}` } as FolderView,
    label: child,
  })),
}));

const flattenOptions = <T>(options: ChipFilterOption<T>[]): ChipFilterOption<T>[] =>
  options.flatMap((option) => [option, ...flattenOptions(option.children ?? [])]);

const LARGE_CIPHERS: PopupCipherViewLike[] = [
  ...LARGE_ORGANIZATIONS.flatMap((org) => {
    const organization = new Organization(new OrganizationData({} as any, {} as any));
    organization.id = org.id as OrganizationId;
    organization.productTierType = org.tier;
    return flattenOptions(
      LARGE_SHARED_FOLDERS.filter((f) => f.value!.organizationId === org.id),
    ).flatMap((folder) =>
      [0, 1].map(() => {
        const cipher = makeLogin();
        cipher.organizationId = org.id as OrganizationId;
        cipher.collectionIds = [folder.value!.id];
        return Object.assign(cipher, {
          organization,
          collections: [folder.value!],
        }) as PopupCipherViewLike;
      }),
    );
  }),
  ...flattenOptions(LARGE_FOLDERS).map((folder) => {
    const cipher = makeLogin();
    cipher.folderId = folder.value!.id;
    return cipher as PopupCipherViewLike;
  }),
  makeCard() as PopupCipherViewLike,
  makeIdentity() as PopupCipherViewLike,
];

/** Avoids constructing the real service, which needs OrganizationService/CollectionService/etc. */
const mockCoachmarkService: Partial<CoachmarkService> = {
  activeStepId: signal(null),
  currentStepNumber: signal(0),
  totalSteps: signal(0),
  isRunning: signal(false),
  isStepActive: () => false,
  getStepPosition: () => undefined,
  getStepTitle: () => "",
  getStepDescription: () => "",
  getStepLearnMoreUrl: () => undefined,
  previousStep: () => Promise.resolve(),
  nextStep: () => Promise.resolve(),
  completeTour: () => Promise.resolve(),
  startTour: () => Promise.resolve(),
};

const buildProviders = (args: StoryArgs) => {
  const autoFillCiphers$ = new BehaviorSubject(args.autoFillCiphers);
  const favoriteCiphers$ = new BehaviorSubject(args.favoriteCiphers);
  const loading$ = new BehaviorSubject(args.loading);

  // The all-items list narrows as the user searches; keep the unfiltered set to search against.
  const allItems = args.filteredCiphers;
  const filteredCiphers$ = new BehaviorSubject(allItems);
  const searchText = signal("");
  const hasSearchText$ = new BehaviorSubject(false);

  // Mirrors the real service: the list counts as filtered when search text or any restored filter
  // narrows it. `showEmptyAutofillTip$` combines this stream, so it must exist on the mock.
  const filtersApplied = Object.values(args.appliedFilters ?? {}).some((value) =>
    Array.isArray(value) ? value.length > 0 : value != null,
  );
  const hasFilterApplied$ = new BehaviorSubject(filtersApplied);

  // Minimal stand-in for the real search service so the toolbar search folds the list live.
  const applyScopedFilter = (text: string) => {
    const term = (text ?? "").trim().toLowerCase();
    searchText.set(text ?? "");
    hasSearchText$.next(term.length > 0);
    hasFilterApplied$.next(filtersApplied || term.length > 0);
    filteredCiphers$.next(
      term ? allItems.filter((c) => c.name.toLowerCase().includes(term)) : allItems,
    );
  };

  // `showRefresh` reads `BrowserPopupUtils.inSidebar(window)`, which checks the window URL for
  // `uilocation=sidebar`. Provide a fake `WINDOW` per story so the refresh control is controlled by
  // injection (isolated per story, including on the docs page) rather than by mutating a global.
  const fakeWindow = {
    location: {
      href: args.inSidebar ? "https://example.com/?uilocation=sidebar" : "https://example.com/",
    },
  } as Window;

  // A signal, matching the real service's return type, so a section header toggle re-renders.
  const collapsedSections = signal(new Set(args.collapsedSections ?? []));

  return [
    { provide: WINDOW, useValue: fakeWindow },
    {
      provide: VaultPopupListTableFiltersService,
      useValue: {
        restoreFilters$: () => of(args.appliedFilters ?? {}),
        saveFilters: () => {},
        filterDialogOpen: signal(false),
        suspended$: () => of(false),
        selectedFilters$: of({
          cipherType: null,
          organization: [] as string[],
          collection: [] as string[],
          folder: [] as string[],
        }),
        cipherTypes$: of(CIPHER_TYPE_OPTIONS),
        organizations$: of(args.organizationOptions ?? ORGANIZATION_OPTIONS),
        organizationNames$: of(args.organizationNames ?? ORGANIZATION_NAMES),
        collections$: of(args.collectionOptions ?? COLLECTION_OPTIONS),
        folders$: of(args.folderOptions ?? FOLDER_OPTIONS),
      },
    },
    {
      provide: VaultPopupItemsService,
      useValue: {
        autoFillCiphers$: autoFillCiphers$.asObservable(),
        favoriteCiphers$: favoriteCiphers$.asObservable(),
        filteredCiphers$: filteredCiphers$.asObservable(),
        // The folder chip's options come from the unsearched list, not the rendered rows.
        activeCiphers$: filteredCiphers$.asObservable(),
        loading$: loading$.asObservable(),
        searchText,
        hasSearchText$: hasSearchText$.asObservable(),
        hasFilterApplied$: hasFilterApplied$.asObservable(),
        // No story exercises the suspended-organization notice.
        showDeactivatedOrg$: of(false),
        // Mirrors the real service: whether the account has any items at all, ignoring search/filters.
        emptyVault$: of(allItems.length === 0),
        applyScopedFilter,
      },
    },
    {
      provide: VaultPopupLoadingService,
      useValue: { loading$: loading$.asObservable() },
    },
    {
      provide: VaultPopupAutofillService,
      useValue: {
        currentTabIsOnBlocklist$: of(args.currentUriIsBlocked ?? false),
        autofillAllowed$: of(false),
        currentAutofillTab$: of(null),
        doAutofill: async () => {},
      },
    },
    {
      provide: VaultPopupSectionService,
      useValue: {
        getOpenDisplayStateForSection: (section: VaultSection) =>
          computed(() => !collapsedSections().has(section)),
        // Persisted for real by the section service; here it just keeps the story interactive.
        updateSectionOpenStoredState: async (section: VaultSection, open: boolean) => {
          collapsedSections.update((sections) => {
            const next = new Set(sections);
            if (open) {
              next.delete(section);
            } else {
              next.add(section);
            }
            return next;
          });
        },
      },
    },
    {
      provide: CompactModeService,
      useValue: { enabled$: of(false) },
    },
    {
      provide: VaultNavService,
      useValue: { viewModel$: () => of(NAV_VIEW_MODEL) },
    },
    // The scoped empty states read the live scope off the real service, so narrow it here rather
    // than stubbing the service out.
    provideEnvironmentInitializer(() => {
      if (args.scope) {
        inject(VaultPopupListTableService).setScope(args.scope);
      }
    }),
    {
      provide: ConfigService,
      useValue: {
        getFeatureFlag$: (flag: FeatureFlag) => {
          if (flag === FeatureFlag.VFO1Foundation) {
            return of(args.vfo1Enabled ?? false);
          }
          return of(false);
        },
      },
    },
    {
      provide: I18nService,
      useFactory: () =>
        new I18nMockService({
          search: "Search",
          searchResults: "Search results",
          // `popup-page` / `popup-header` strings, for the stories that render the full page.
          // `back` and `vault` are already defined below for the filter chips.
          loading: "Loading",
          appLogoLabel: "Bitwarden",
          resetSearch: "Reset search",
          clearSearchTooltip: "Clear by clicking here or pressing Esc.",
          name: "Name",
          autofillSuggestions: "Autofill suggestions",
          autofillSuggestionsTip: "Save a login item for this site to autofill",
          itemSuggestions: "Suggested items",
          // Sidebar-only autofill refresh control; not rendered in Storybook (not a sidebar).
          refresh: "Refresh",
          favorites: "Favorites",
          allItems: "All items",
          typeLogin: "Login",
          typeCard: "Card",
          typeIdentity: "Identity",
          fill: "Fill",
          // Accessible row titles (appA11yTitle on the row button and attachment icon)
          autofillTitle: "Autofill - __$1__",
          autofillTitleWithField: "Autofill - __$1__ - __$2__",
          viewItemTitle: "View item - __$1__",
          viewItemTitleWithField: "View item - __$1__ - __$2__",
          attachments: "Attachments",
          // Org-icon tooltip (appA11yTitle) for ciphers in multiple shared folders
          nSharedFolders: "__$1__ shared folders",
          noItemsMatchSearch: "No items match your search",
          nothingToShow: "Nothing to show",
          // Copyable-field labels used by app-item-copy-actions
          username: "Username",
          password: "Password",
          verificationCodeTotp: "Verification code (TOTP)",
          securityCode: "Security code",
          cardNumber: "Card number",
          address: "Address",
          email: "Email",
          phone: "Phone",
          copy: "Copy",
          moreOptionsLabelNoPlaceholder: "More options",
          copyFieldCipherName: "Copy __$1__ for __$2__",
          copyInfoTitle: "Copy info for __$1__",
          copyNoteTitle: "Copy note for __$1__",
          noValuesToCopy: "No values to copy",
          copyUsername: "Copy username",
          copyPassword: "Copy password",
          copyVerificationCode: "Copy verification code",
          copyNumber: "Copy number",
          copySecurityCode: "Copy security code",
          copyEmail: "Copy email",
          copyAddress: "Copy address",
          copyPhone: "Copy phone",
          close: "Close",
          // app-item-more-options menu
          autofillVerb: "Autofill",
          view: "View",
          favorite: "Favorite",
          unfavorite: "Unfavorite",
          edit: "Edit",
          clone: "Clone",
          assignToCollections: "Assign to shared folders",
          archiveVerb: "Archive",
          upgradeToUseArchive: "Upgrade to use archive",
          delete: "Delete",
          launchWebsiteForName: "Launch __$1__",
          itemCount: "__$1__ items",
          // Toolbar filter chips (and the responsive filter dialog they collapse into)
          all: "All",
          type: "Type",
          vault: "Vault",
          vaults: "Vaults",
          collection: "Collection",
          sharedFolders: "Shared folders",
          folder: "Folder",
          myFolders: "My folders",
          filter: "Filter",
          filters: "Filters",
          filtersSelected: "__$1__ selected",
          removeItem: "Remove __$1__",
          // The active-filter chip group's "+N" chip and its popover.
          showMore: "Show more",
          showMoreCount: "Show __$1__ more",
          clear: "Clear",
          clearAll: "Clear all",
          // Toolbar filter row: the labeled toggle, "+N" chip, filter menus and dialog.
          quickFilters: "Quick filters",
          quickFiltersApplied: "Quick filters, __$1__ applied",
          hideFilters: "Hide filters",
          showFilters: "Show filters",
          showFiltersApplied: "Show filters (__$1__ applied)",
          clearAllFilters: "Clear all filters",
          showMoreFilters: "Show __$1__ more filters",
          filterSelectedCount: "__$1__ selected",
          clearSelection: "Clear selection",
          clearSearch: "Clear search",
          noFiltersMatchTerm: "No filters match \u201c__$1__\u201d",
          oneFilterResult: "1 result",
          filterResults: "__$1__ results",
          backTo: "Back to __$1__",
          viewItemsIn: "View items in __$1__",
          deactivated: "Deactivated",
          organizationIsDeactivated: "Organization is deactivated",
          contactYourOrgAdmin:
            "Items in deactivated organizations cannot be accessed. Contact your organization owner for assistance.",
          done: "Done",
          back: "Back",
          // The tour's coachmarks render their popover templates even when no step is active.
          learnMore: "Learn more",
          coachmarkStepsIndicator: "__$1__ of __$2__",
          next: "Next",
          noMatchingItems: "No matching items",
          noDetailsToCopy: "No details to copy",
          importItems: "Import items",
          emptyMyItems: "No items in My items",
          emptyMyItemsDescription:
            "My items is your private space for storing items that stay owned by $VAULT_NAME$ but aren't visible to other members.",
          noItemsMatchSearchTerm: (term) => `No items match "${term}"`,
          noItemsMatchSelectedFilters: "No items match selected filters",
          noItemsInMyVault: "No items in My vault",
          noItemsInVaults: "Your vaults are empty",
          noItemsInOrganizationVault: (name) => `No items in ${name}`,
          noItemsInSharedFolder: (name) => `No items in ${name}`,
          noItemsInFolder: (name) => `No items in ${name}`,
          emptyVaultsDescription: "Add logins, IDs, cards, and other items to get started.",
          emptySharedFolderDescription: (name) =>
            `Add items to this shared folder, then give access to other ${name} members.`,
          emptyFolderDescription:
            "Add items to this folder. You’ll be able to quickly access them using vault filters.",
          noItemsInTrash: "No items in trash",
          noItemsInTrashDescription:
            "Items you delete will appear here and be permanently deleted after 30 days.",
          noItemsInArchive: "No items in archive",
          noItemsInArchiveDesc:
            "Archived items will appear here and will be excluded from general search results and autofill suggestions.",
        }),
    },
    { provide: LogService, useFactory: () => new ConsoleLogService(true) },
    {
      provide: EnvironmentService,
      useValue: { environment$: of({ getIconsUrl: () => "https://icons.bitwarden.net" }) },
    },
    {
      // Favicons off so snapshots don't attempt remote favicon fetches during Chromatic builds,
      // which would make the rendered icons non-deterministic (and require network access offline).
      provide: DomainSettingsService,
      useValue: { showFavicons$: of(false) },
    },
    {
      provide: VaultCopyButtonsService,
      useValue: { showQuickCopyActions$: of(false) },
    },
    {
      provide: AccountService,
      useValue: { activeAccount$: of({ id: "story-user-id" }) },
    },
    {
      provide: StateProvider,
      useValue: {
        getUserState$: () => of({ hasSeen: false, hasDismissed: false }),
        getUser: () => ({ update: async () => {} }),
      },
    },
    { provide: RevealedCipherService, useClass: NoopRevealedCipherService },
    {
      provide: RestrictedItemTypesService,
      useValue: { restricted$: of([]) },
    },
    { provide: CipherService, useValue: {} },
    { provide: PasswordRepromptService, useValue: { passwordRepromptCheck: async () => true } },
    { provide: ToastService, useValue: {} },
    { provide: DialogService, useValue: {} },
    { provide: OrganizationService, useValue: { hasOrganizations: () => of(false) } },
    {
      provide: CipherAuthorizationService,
      useValue: {
        canDeleteCipher$: () => of(false),
        canCloneCipher$: () => of(false),
      },
    },
    { provide: CollectionService, useValue: { decryptedCollections$: () => of([]) } },
    { provide: CipherArchiveService, useValue: { userCanArchive$: () => of(false) } },
    {
      provide: PlatformUtilsService,
      useValue: {},
    },
    { provide: EventCollectionService, useValue: {} },
    { provide: TotpService, useValue: {} },
    { provide: CoachmarkService, useValue: mockCoachmarkService },
    {
      provide: VaultPopupTourService,
      useValue: {
        sharedFoldersRow: signal(null),
        filterDialogOpen: signal(false),
        filterRowHeldOpen: signal(false),
      },
    },
    {
      provide: VaultQuickFilterSettingsService,
      useValue: {
        enabled$: of((args.quickFiltersFlag ?? true) && (args.quickFilters ?? true)),
      },
    },
    {
      provide: VaultPopupListFiltersService,
      useValue: {
        filterVisibilityState$: of(args.filtersExpanded ?? true),
        updateFilterVisibility: async () => {},
      },
    },
    {
      provide: BillingAccountProfileStateService,
      useValue: { hasPremiumFromAnySource$: () => of(true) },
    },
    { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
    { provide: VaultPopupScrollPositionService, useValue: { restoresCollapse: () => false } },
    {
      provide: ActivatedRoute,
      useValue: { snapshot: { queryParams: {}, paramMap: new Map() }, queryParams: of({}) },
    },
    // `popup-header`'s back button, for the stories that render the full page layout.
    { provide: PopupRouterCacheService, useValue: { back: () => Promise.resolve(true) } },
    {
      // The rows' more-options menu hosts the share entry point, which asks whether the
      // item can be shared. Stubbed so the real service is not constructed.
      provide: ShareLinkService,
      useValue: { cipherCanBeShared$: () => of(false) },
    },
  ];
};

export default {
  title: "Browser/Vault/VaultPopupListTable",
  component: VaultPopupListTableComponent,
} as Meta<VaultPopupListTableComponent>;

// `StoryArgs` is the input to `buildProviders`, not Storybook args (data flows through providers,
// not the args table), so the Story type is keyed on the component alone.
type Story = StoryObj<VaultPopupListTableComponent>;

export const Default: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        // Mirrors the real service: `filteredCiphers$` is the full list, so it also
        // contains the autofill and favorite ciphers that render in their own sections.
        filteredCiphers: [...AUTOFILL_CIPHERS, ...FAVORITE_CIPHERS, ...ALL_ITEM_CIPHERS],
        loading: false,
      }),
    }),
  ],
  render: () => ({
    template: `<div class="tw-flex tw-flex-col" style="height: 500px"><app-vault-popup-list-table></app-vault-popup-list-table></div>`,
  }),
};

export const VaultPage: Story = {
  parameters: { chromatic: { disableSnapshot: true } },
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: [
          ...AUTOFILL_CIPHERS,
          ...FAVORITE_CIPHERS,
          ...ALL_ITEM_CIPHERS,
          ...SHARED_FOLDER_CIPHERS,
        ],
        loading: false,
        vfo1Enabled: true,
        collectionOptions: SHARED_FOLDER_OPTIONS,
      }),
    }),
    moduleMetadata({ imports: [PopupPageComponent, PopupHeaderComponent, CalloutModule] }),
  ],
  render: () => ({
    // The popup's own viewport height, so there is genuinely more list than fits.
    template: /* HTML */ `
      <div class="tw-border tw-border-solid tw-border-secondary-300" style="height: 600px">
        <popup-page [collapseAboveScrollArea]="true">
          <popup-header slot="header" pageTitle="Vault"></popup-header>
          <ng-container slot="above-scroll-area">
            <bit-callout class="[&_aside]:!tw-mb-0" title="Unlock advanced security" [icon]="null">
              Get stronger protection with Bitwarden Premium.
            </bit-callout>
          </ng-container>
          <div class="tw-flex tw-flex-col tw-justify-center tw-h-full">
            <app-vault-popup-list-table></app-vault-popup-list-table>
          </div>
        </popup-page>
      </div>
    `,
  }),
};

export const VaultPageShortScroll: Story = {
  parameters: { chromatic: { disableSnapshot: true } },
  decorators: [
    applicationConfig({
      providers: buildProviders({
        // One section only, so the content height is easy to reason about.
        autoFillCiphers: [],
        favoriteCiphers: [],
        filteredCiphers: ALL_ITEM_CIPHERS,
        loading: false,
        vfo1Enabled: true,
      }),
    }),
    moduleMetadata({ imports: [PopupPageComponent, PopupHeaderComponent] }),
  ],
  render: () => ({
    // Deliberately shorter than `VaultPage`, to land the overflow under the collapsible height.
    template: /* HTML */ `
      <div class="tw-border tw-border-solid tw-border-secondary-300" style="height: 520px">
        <popup-page [collapseAboveScrollArea]="true">
          <popup-header slot="header" pageTitle="Vault"></popup-header>
          <div class="tw-flex tw-flex-col tw-justify-center tw-h-full">
            <app-vault-popup-list-table></app-vault-popup-list-table>
          </div>
        </popup-page>
      </div>
    `,
  }),
};

export const Loading: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: [],
        favoriteCiphers: [],
        filteredCiphers: [],
        loading: true,
      }),
    }),
  ],
  render: () => ({
    template: `<div class="tw-flex tw-flex-col" style="height: 500px"><app-vault-popup-list-table></app-vault-popup-list-table></div>`,
  }),
};

export const EmptyVault: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: [],
        favoriteCiphers: [],
        filteredCiphers: [],
        loading: false,
      }),
    }),
  ],
  render: () => ({
    template: `<div class="tw-flex tw-flex-col" style="height: 500px"><app-vault-popup-list-table></app-vault-popup-list-table></div>`,
  }),
};

// Scoped to an organization whose vault is empty while the account still holds items elsewhere:
// the copy names the organization rather than claiming every vault is empty.
export const EmptyOrganizationVault: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: [],
        favoriteCiphers: [],
        filteredCiphers: [],
        loading: false,
        scope: {
          type: VaultScopeType.Organization,
          organizationId: "org-engineering" as OrganizationId,
        },
      }),
    }),
  ],
  render: () => ({
    template: `<div class="tw-flex tw-flex-col" style="height: 500px"><app-vault-popup-list-table></app-vault-popup-list-table></div>`,
  }),
};

// Scoped to the personal vault when it is the empty one.
export const EmptyPersonalVault: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: [],
        favoriteCiphers: [],
        filteredCiphers: [],
        loading: false,
        scope: { type: VaultScopeType.MyVault },
      }),
    }),
  ],
  render: () => ({
    template: `<div class="tw-flex tw-flex-col" style="height: 500px"><app-vault-popup-list-table></app-vault-popup-list-table></div>`,
  }),
};

// Rendered as if in the sidebar (`inSidebar: true` provides a fake window whose URL carries
// `uilocation=sidebar`): the autofill section header shows the refresh button. The injected window
// scopes this to this story alone, so the control never leaks into the others on the docs page.
export const SidebarRefresh: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: [...AUTOFILL_CIPHERS, ...FAVORITE_CIPHERS, ...ALL_ITEM_CIPHERS],
        loading: false,
        inSidebar: true,
      }),
    }),
  ],
  render: () => ({
    template: `<div class="tw-flex tw-flex-col" style="height: 500px"><app-vault-popup-list-table></app-vault-popup-list-table></div>`,
  }),
};

const ALL_CIPHERS = [...AUTOFILL_CIPHERS, ...FAVORITE_CIPHERS, ...ALL_ITEM_CIPHERS];

/** The popup's two widths: Appearance > Extension width > Narrow (380px) and the default (480px). */
const framed = (width: number) => ({
  template: `<div class="tw-flex tw-flex-col" style="height: 560px; width: ${width}px"><app-vault-popup-list-table></app-vault-popup-list-table></div>`,
});

const APPLIED_FILTERS = {
  cipherType: CipherType.Login,
  organization: [ORGANIZATION_OPTIONS[1].value.id],
  folder: [FOLDER_OPTIONS[0].value.id, FOLDER_OPTIONS[1].value.id],
};

export const ActiveFilters: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: ALL_CIPHERS,
        loading: false,
        appliedFilters: APPLIED_FILTERS,
      }),
    }),
  ],
  render: () => framed(480),
  parameters: {
    chromatic: {
      viewports: [PopupWidthOptions.narrow, PopupWidthOptions.default, 1280],
    },
  },
};

export const NarrowWidth: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: ALL_CIPHERS,
        loading: false,
      }),
    }),
  ],
  render: () => framed(PopupWidthOptions.narrow),
};

export const NarrowWidthActiveFilters: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: ALL_CIPHERS,
        loading: false,
        appliedFilters: APPLIED_FILTERS,
      }),
    }),
  ],
  render: () => framed(PopupWidthOptions.narrow),
};

export const QuickFiltersOff: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: ALL_CIPHERS,
        loading: false,
        quickFilters: false,
      }),
    }),
  ],
  render: () => framed(480),
};

export const QuickFiltersFlagOff: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: ALL_CIPHERS,
        loading: false,
        quickFilters: true,
        quickFiltersFlag: false,
      }),
    }),
  ],
  render: () => framed(480),
};

export const QuickFiltersOffNarrow: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: ALL_CIPHERS,
        loading: false,
        quickFilters: false,
      }),
    }),
  ],
  render: () => framed(360),
};

export const FiltersCollapsed: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: ALL_CIPHERS,
        loading: false,
        filtersExpanded: false,
      }),
    }),
  ],
  render: () => framed(480),
};

export const FiltersCollapsedActive: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: ALL_CIPHERS,
        loading: false,
        filtersExpanded: false,
        appliedFilters: APPLIED_FILTERS,
      }),
    }),
  ],
  render: () => framed(480),
};

export const SuspendedOrganization: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: ALL_CIPHERS,
        loading: false,
        organizationOptions: [
          ...ORGANIZATION_OPTIONS,
          {
            value: { id: "org-umbrella", name: "Umbrella Group", enabled: false } as Organization,
            label: "Umbrella Group",
            iconTile: orgIconTile(ProductTierType.Enterprise),
          },
        ],
      }),
    }),
  ],
  render: () => framed(480),
  play: async ({ canvasElement }) => {
    await openFilter(canvasElement, "organization");
  },
};

const openFilter = async (canvasElement: HTMLElement, key: string) => {
  const trigger = canvasElement.querySelector<HTMLElement>(
    `[data-testid="vault-filter-${key}"] [data-testid="filter-menu-trigger"]`,
  );
  await waitFor(() => expect(trigger).not.toBeNull());
  await userEvent.click(trigger!);
  // The popover renders into the overlay container, outside the canvas.
  await waitFor(() =>
    expect(canvasElement.ownerDocument.querySelector("[data-filter-option-row]")).not.toBeNull(),
  );
};

const LARGE_ARGS: StoryArgs = {
  autoFillCiphers: [],
  favoriteCiphers: [],
  filteredCiphers: LARGE_CIPHERS,
  loading: false,
  organizationOptions: LARGE_ORGANIZATION_OPTIONS,
  organizationNames: LARGE_ORGANIZATION_NAMES,
  collectionOptions: LARGE_SHARED_FOLDERS,
  folderOptions: LARGE_FOLDERS,
};

export const LargeAccount: Story = {
  decorators: [applicationConfig({ providers: buildProviders(LARGE_ARGS) })],
  render: () => framed(480),
};

export const LargeAccountNarrow: Story = {
  decorators: [applicationConfig({ providers: buildProviders(LARGE_ARGS) })],
  render: () => framed(PopupWidthOptions.narrow),
};

export const LargeAccountSharedFolderOpen: Story = {
  decorators: [applicationConfig({ providers: buildProviders(LARGE_ARGS) })],
  render: () => framed(480),
  play: async ({ canvasElement }) => {
    await openFilter(canvasElement, "collection");
  },
};

export const LargeAccountFolderOpen: Story = {
  decorators: [applicationConfig({ providers: buildProviders(LARGE_ARGS) })],
  render: () => framed(PopupWidthOptions.narrow),
  play: async ({ canvasElement }) => {
    await openFilter(canvasElement, "folder");
  },
};

export const LargeAccountActiveFilters: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        ...LARGE_ARGS,
        appliedFilters: {
          cipherType: CipherType.Login,
          organization: ["org-acme", "org-umbrella"],
          collection: ["col-acme-engineering", "col-globex-finance"],
          folder: ["folder-banking", "folder-work-2025"],
        },
      }),
    }),
  ],
  render: () => framed(480),
};

// Both collapsible sections start closed, so only their headers render. The autofill section isn't
// `collapsible`, so it stays expanded.
export const CollapsedSections: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: [...AUTOFILL_CIPHERS, ...FAVORITE_CIPHERS, ...ALL_ITEM_CIPHERS],
        loading: false,
        collapsedSections: ["favorites", "allItems"],
      }),
    }),
  ],
  render: () => ({
    template: `<div class="tw-flex tw-flex-col" style="height: 500px"><app-vault-popup-list-table></app-vault-popup-list-table></div>`,
  }),
};

// The current tab is blocklisted: the autofill section heading reads "Suggested items"
// instead of "Autofill suggestions", and autofill is no longer the primary click action.
export const BlockedUri: Story = {
  decorators: [
    applicationConfig({
      providers: buildProviders({
        autoFillCiphers: AUTOFILL_CIPHERS,
        favoriteCiphers: FAVORITE_CIPHERS,
        filteredCiphers: [...AUTOFILL_CIPHERS, ...FAVORITE_CIPHERS, ...ALL_ITEM_CIPHERS],
        loading: false,
        currentUriIsBlocked: true,
      }),
    }),
  ],
  render: () => ({
    template: `<div class="tw-flex tw-flex-col" style="height: 500px"><app-vault-popup-list-table></app-vault-popup-list-table></div>`,
  }),
};

/** Attaches the real scroll restore the way `VaultComponent` does: once loaded, onto the live region. */
@Component({
  selector: "story-restore-vault-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PopupPageComponent, PopupHeaderComponent, VaultPopupListTableComponent],
  template: /* HTML */ `
    <div class="tw-border tw-border-solid tw-border-secondary-300" style="height: 600px">
      <popup-page [collapseAboveScrollArea]="true">
        <popup-header slot="header" pageTitle="Vault"></popup-header>
        <div class="tw-flex tw-flex-col tw-justify-center tw-h-full">
          <app-vault-popup-list-table></app-vault-popup-list-table>
        </div>
      </popup-page>
    </div>
  `,
})
class StoryRestoreVaultPageComponent implements OnDestroy {
  private readonly scrollPosition = inject(VaultPopupScrollPositionService);

  constructor() {
    combineLatest([
      inject(ScrollLayoutService).scrollableRef$,
      inject(VaultPopupLoadingService).loading$,
    ])
      .pipe(
        filter(([ref, loading]) => !!ref?.nativeElement && !loading),
        map(([ref]) => ref!.nativeElement),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((element) => this.scrollPosition.start(element));
  }

  ngOnDestroy() {
    this.scrollPosition.stop();
  }
}

@Component({
  selector: "story-item-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterModule],
  template: `<a routerLink="/tabs/vault">Back to vault</a>`,
})
class StoryItemPageComponent {}

/** Stubs the real scroll restore and router would collide with. */
const RESTORE_STUBBED = [Router, VaultPopupScrollPositionService];

/**
 * Scroll down, open an item, then go back: the collapsing regions should arrive collapsed and stay
 * that way. Each arrival loads for 150ms, as the popup does.
 */
export const RestoreScrollPosition: Story = {
  parameters: { chromatic: { disableSnapshot: true } },
  decorators: [
    applicationConfig({
      providers: [
        ...buildProviders({
          autoFillCiphers: AUTOFILL_CIPHERS,
          favoriteCiphers: FAVORITE_CIPHERS,
          filteredCiphers: [...AUTOFILL_CIPHERS, ...FAVORITE_CIPHERS, ...ALL_ITEM_CIPHERS],
          loading: false,
          vfo1Enabled: true,
        }).filter((provider) => !RESTORE_STUBBED.includes((provider as { provide?: any }).provide)),
        {
          provide: VaultPopupLoadingService,
          useValue: {
            loading$: defer(() =>
              timer(150).pipe(
                map(() => false),
                startWith(true),
              ),
            ),
          },
        },
        { provide: VAULT_BASE_ROUTE, useValue: "/tabs/vault" },
        importProvidersFrom(
          RouterModule.forRoot(
            [
              { path: "tabs/vault", component: StoryRestoreVaultPageComponent },
              { path: "view-cipher", component: StoryItemPageComponent },
              { path: "**", redirectTo: "tabs/vault" },
            ],
            { useHash: true },
          ),
        ),
      ],
    }),
    moduleMetadata({ imports: [RouterOutlet] }),
  ],
  render: () => ({ template: `<router-outlet></router-outlet>` }),
};
