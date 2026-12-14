import { CdkVirtualScrollViewport } from "@angular/cdk/scrolling";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  Signal,
  signal,
  WritableSignal,
} from "@angular/core";
import { ComponentFixture, fakeAsync, TestBed, tick } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { of, Subject, throwError } from "rxjs";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { SearchService } from "@bitwarden/common/vault/abstractions/search.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { Fido2CredentialView } from "@bitwarden/common/vault/models/view/fido2-credential.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { LoginUriView } from "@bitwarden/common/vault/models/view/login-uri.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import {
  SearchService as DefaultSearchService,
  SearchTextDebounceInterval,
} from "@bitwarden/common/vault/services/search.service";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import {
  BitTableV2Component,
  ButtonModule,
  DialogService,
  FilterControl,
  FilterMenuComponent,
  FilterOptionRow,
  BitTableToolbarComponent,
  FilterSectionComponent,
  MenuTriggerForDirective,
  PopoverRef,
  PopoverService,
  SelectionConfig,
} from "@bitwarden/components";
import { Measurement } from "@bitwarden/logging";
import { CipherListView } from "@bitwarden/sdk-internal";

import { ALL_ITEMS_SCOPE, VaultScope, VaultScopeType } from "../../models/vault-scope";
import { CopyCipherFieldService } from "../../services/copy-cipher-field.service";
import { VaultBatchBarService, VaultSelectionSource } from "../../services/vault-batch-bar.service";
import { VAULT_ITEM_COLUMN, VaultItemColumn } from "../../tokens/vault-item-column.token";
import {
  VAULT_ITEM_FILTER,
  VaultItemFilter,
  VaultItemFilterOption,
} from "../../tokens/vault-item-filter.token";
import { MY_VAULT, NO_FOLDER } from "../../utils/vault-filter-predicates";
import { CoachmarkStepId } from "../coachmark/coachmark-step";
import { CoachmarkService } from "../coachmark/coachmark.service";

import {
  MAX_SELECTION_COUNT,
  PASSKEY_TYPE_FILTER,
  VaultItemsTableColumn,
  VaultItemsTableComponent,
  VaultItemsTableFilters,
} from "./vault-items-table.component";

/** Builds a `CipherView` — the fully decrypted shape. */
function cipherView(overrides: Partial<CipherView> = {}): CipherView {
  if (!overrides.organizationId && overrides.collectionIds?.length) {
    throw new Error(
      "Fixture is in the individual vault but has shared folders; only organization-owned items " +
        "can belong to a shared folder.",
    );
  }

  const cipher = new CipherView();
  cipher.id = "cipher-1";
  cipher.name = "Amazon";
  cipher.type = CipherType.Login;
  Object.assign(cipher, overrides);
  return cipher;
}

/**
 * Builds a `CipherListView` — the lighter SDK shape the table must handle equally. Its `type`
 * and `subtitle` differ in kind from `CipherView`, which is what makes it worth covering.
 */
function cipherListView(overrides: Partial<CipherListView> = {}): CipherListView {
  return {
    id: "cipher-1",
    name: "Amazon",
    subtitle: "derek@example.com",
    type: { login: { fido2Credentials: 0, hasTotp: false, totp: undefined } },
    favorite: false,
    organizationId: undefined,
    folderId: undefined,
    collectionIds: [],
    copyableFields: [],
    ...overrides,
  } as unknown as CipherListView;
}

/** Projects conditional toolbar actions the supported way — inside a static `slot="toolbar"`. */
@Component({
  selector: "test-wrapped-toolbar-host",
  template: `
    <vault-items-table [ciphers]="[]">
      <div slot="toolbar">
        @if (show()) {
          <button id="toolbar-action" type="button">Add</button>
        }
      </div>
    </vault-items-table>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VaultItemsTableComponent],
})
class WrappedToolbarHostComponent {
  readonly show = signal(true);
}

/** Projects the same actions with the control flow block itself as the projected node. */
@Component({
  selector: "test-bare-toolbar-host",
  template: `
    <vault-items-table [ciphers]="[]">
      @if (show()) {
        <button slot="toolbar" id="toolbar-action" type="button" bitButton>Import</button>
        <span slot="toolbar" id="toolbar-second">Add</span>
      }
    </vault-items-table>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VaultItemsTableComponent, ButtonModule],
})
class BareToolbarHostComponent {
  readonly show = signal(true);
}

/**
 * Stub for a host-provided column's cell, rendering its row's name so a test can tell which row
 * each instance received.
 */
@Component({
  selector: "test-item-column-cell",
  template: `<span>{{ cipher().name }}</span>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class ItemColumnCellStubComponent {
  readonly cipher = input.required<CipherViewLike>();
}

/**
 * The column the host under test provides. Read lazily by {@link ItemColumnHostComponent}'s
 * factory, so a test can set it before creating the host.
 */
let itemColumn: VaultItemColumn | undefined;

/** A visible column keyed `status`, with `overrides` applied. */
function itemColumnDouble(overrides: Partial<VaultItemColumn> = {}): VaultItemColumn {
  return {
    key: "status",
    label: "Status",
    component: ItemColumnCellStubComponent,
    visible$: () => of(true),
    ...overrides,
  };
}

/** Hosts the table beneath a node injector carrying the optional extra column. */
@Component({
  selector: "test-item-column-host",
  template: `<vault-items-table
    [ciphers]="ciphers()"
    [scope]="scope()"
    [organizations]="organizations()"
  ></vault-items-table>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VaultItemsTableComponent],
  providers: [{ provide: VAULT_ITEM_COLUMN, useFactory: () => itemColumn }],
})
class ItemColumnHostComponent {
  readonly ciphers = signal<CipherViewLike[]>([]);
  readonly scope = signal<VaultScope | undefined>(undefined);
  readonly organizations = signal<Organization[]>([]);
}

/**
 * The filter the host under test provides. Read lazily by {@link ItemFilterHostComponent}'s
 * factory, so a test can set it before creating the host.
 */
let itemFilter: VaultItemFilter | undefined;

/** Hosts the table beneath a node injector carrying the optional contributed filter. */
@Component({
  selector: "test-item-filter-host",
  template: `<vault-items-table
    [ciphers]="ciphers()"
    [initialFilterValues]="initialFilterValues()"
  ></vault-items-table>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VaultItemsTableComponent],
  providers: [{ provide: VAULT_ITEM_FILTER, useFactory: () => itemFilter }],
})
class ItemFilterHostComponent {
  readonly ciphers = signal<CipherViewLike[]>([]);
  readonly initialFilterValues = signal<Partial<VaultItemsTableFilters> | undefined>(undefined);
}

function batchBarDouble() {
  const source = signal<VaultSelectionSource<CipherViewLike> | undefined>(undefined);
  const selected = computed(() => source()?.selected() ?? []);
  return {
    source,
    selected,
    selectedCount: computed(() => selected().length),
    barVisible: computed(() => selected().length > 0),
    registerSelection: (next: VaultSelectionSource<CipherViewLike>) => {
      source.set(next);
      return () => {
        if (source() === next) {
          source.set(undefined);
        }
      };
    },
  };
}

describe("VaultItemsTableComponent", () => {
  let fixture: ComponentFixture<VaultItemsTableComponent<CipherViewLike>>;
  let component: VaultItemsTableComponent<CipherViewLike>;
  let searchService: DefaultSearchService;
  let batchBar: ReturnType<typeof batchBarDouble>;
  let activeStepId: WritableSignal<CoachmarkStepId | null>;
  let coachmark: Partial<CoachmarkService>;
  let popoverService: MockProxy<PopoverService>;

  // CDK's CdkVirtualScrollViewport.ngOnInit() defers initialization in a Promise.resolve().then(),
  // which never resolves during synchronous fixture.detectChanges() calls in JSDOM. Patch it to
  // run synchronously so the scroll strategy attaches and sets the rendered range before
  // CdkVirtualForOf.ngDoCheck() runs, allowing rows to appear in the same detectChanges() call.
  const originalNgOnInit = CdkVirtualScrollViewport.prototype.ngOnInit;
  beforeAll(() => {
    CdkVirtualScrollViewport.prototype.ngOnInit = function (this: CdkVirtualScrollViewport) {
      (this as any)["_measureViewportSize"]();
      (this as any)["_scrollStrategy"].attach(this);
    };
  });
  afterAll(() => {
    CdkVirtualScrollViewport.prototype.ngOnInit = originalNgOnInit;
  });

  beforeEach(async () => {
    batchBar = batchBarDouble();
    activeStepId = signal<CoachmarkStepId | null>(null);
    coachmark = {
      activeStepId,
      isStepActive: (id: CoachmarkStepId) => activeStepId() === id,
      getStepPosition: () => "left-start",
      getStepTitle: () => "",
      getStepDescription: () => "",
      getStepLearnMoreUrl: () => undefined,
      currentStepNumber: signal(1),
      totalSteps: signal(1),
    };
    popoverService = mock<PopoverService>();
    popoverService.open.mockReturnValue(mock<PopoverRef>());
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);

    const avatarService = mock<AvatarService>();
    avatarService.getUserAvatarColor$.mockReturnValue(of("#175ddc"));

    const environmentService = mock<EnvironmentService>();
    environmentService.environment$ = of({
      getIconsUrl: () => "https://icons.example.com",
    } as any);

    const domainSettingsService = mock<DomainSettingsService>();
    domainSettingsService.showFavicons$ = of(false);

    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(false));

    searchService = new DefaultSearchService(
      mock<LogService>({ startMeasurement: () => mock<Measurement>() }),
      {
        locale$: of("en"),
      } as I18nService,
    );

    await TestBed.configureTestingModule({
      imports: [VaultItemsTableComponent],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: AccountService, useValue: accountService },
        { provide: AvatarService, useValue: avatarService },
        // The real search service, not a double — the table's contract is that its search matches
        // what a client's own vault search matches, and a double could only assert fiction.
        { provide: SearchService, useValue: searchService },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: DomainSettingsService, useValue: domainSettingsService },
        { provide: ConfigService, useValue: configService },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: CopyCipherFieldService, useValue: mock<CopyCipherFieldService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
        { provide: PremiumUpgradeNudgeService, useValue: mock<PremiumUpgradeNudgeService>() },
        { provide: VaultBatchBarService, useValue: batchBar },
        provideRouter([]),
        { provide: CoachmarkService, useValue: coachmark },
        { provide: PopoverService, useValue: popoverService },
      ],
    }).compileComponents();

    fixture =
      TestBed.createComponent<VaultItemsTableComponent<CipherViewLike>>(VaultItemsTableComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput("ciphers", []);
  });

  /** The component's single filter predicate, which the table derives every other state from. */
  function applyFilter(cipher: CipherViewLike, values: Record<string, unknown>): boolean {
    return component["filter"]()(cipher, values as never);
  }

  /** The projected `bit-table-v2` instance, for driving its registered `FilterControl`s directly. */
  function bitTable(): BitTableV2Component<
    CipherViewLike,
    VaultItemsTableColumn,
    VaultItemsTableFilters
  > {
    return fixture.debugElement.query(By.directive(BitTableV2Component)).componentInstance;
  }

  /** The registered `FilterControl` for a chip's `key` (or the adopted `bit-search`, under `"search"`). */
  function filterControl(key: string): FilterControl {
    const control = bitTable()
      .filterControls()
      .find((c) => c.key() === key);
    if (!control) {
      throw new Error(`No FilterControl registered under key "${key}"`);
    }
    return control;
  }

  /** The `bit-filter-menu` registered under `key` — every `FilterControl` here is one. */
  function filterMenu(key: string): FilterMenuComponent {
    return filterControl(key) as unknown as FilterMenuComponent;
  }

  /**
   * Types into the search box and settles the async search: the pipeline's `toObservable` sources
   * flush on change detection, its debounce on `tick`, and the resolved matches on the pass after.
   * Only callable from `fakeAsync`.
   */
  function search(term: string): void {
    filterControl("search").setValue(term);
    fixture.detectChanges();
    tick(SearchTextDebounceInterval);
    fixture.detectChanges();
  }

  /** The names of the rows surviving the table's filters — what it renders, pre-sort. */
  function filteredNames(): string[] {
    return bitTable()
      .filtered()
      .map((cipher) => cipher.name);
  }

  describe("clicking a row cell", () => {
    /** The `role="cell"` divs of the first body row, in column order. */
    function firstRowCells(): HTMLElement[] {
      const row = fixture.nativeElement.querySelector("bit-row");
      return Array.from(row.querySelectorAll('[role="cell"]'));
    }

    /**
     * The data cells — everything between the selection checkbox cell and the actions cell, which
     * are the two the row-click affordance deliberately leaves to their own controls.
     */
    function firstRowDataCells(): HTMLElement[] {
      return firstRowCells().slice(1, -1);
    }

    /** Two ciphers spanning both vaults, so every optional column and its chips render. */
    function renderRows(itemAction?: jest.Mock) {
      fixture.componentRef.setInput("ciphers", [
        cipherView({ id: "a", name: "Amazon", organizationId: "org-1", collectionIds: ["col-1"] }),
        cipherView({ id: "b", name: "Bank" }),
      ]);
      fixture.componentRef.setInput("organizations", [
        { id: "org-1", name: "Acme corporation" } as Organization,
      ]);
      fixture.componentRef.setInput("collections", [
        { id: "col-1", name: "Operations" } as CollectionView,
      ]);
      if (itemAction) {
        fixture.componentRef.setInput("itemAction", itemAction);
      }
      fixture.detectChanges();
    }

    it("runs itemAction from any data cell, not just the name button", () => {
      const itemAction = jest.fn();
      renderRows(itemAction);

      const dataCells = firstRowDataCells();
      expect(dataCells.length).toBeGreaterThan(1);

      for (const cell of dataCells) {
        itemAction.mockClear();
        cell.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        expect(itemAction).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
      }
    });

    it("fires once, not twice, when the name button itself is clicked", () => {
      const itemAction = jest.fn();
      renderRows(itemAction);

      const nameButton = fixture.nativeElement.querySelector("bit-row button[vaultTableRowName]");
      nameButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      expect(itemAction).toHaveBeenCalledTimes(1);
    });

    it("leaves the filter chips inside a cell to their own click handler", () => {
      const itemAction = jest.fn();
      renderRows(itemAction);

      const chip = fixture.nativeElement.querySelector("bit-row button[bit-chip-action]");
      expect(chip).not.toBeNull();
      chip.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      expect(itemAction).not.toHaveBeenCalled();
    });

    it("ignores modifier clicks so selection and browser gestures stay available", () => {
      const itemAction = jest.fn();
      renderRows(itemAction);
      const cell = firstRowDataCells()[0];

      for (const modifier of ["ctrlKey", "metaKey", "shiftKey", "altKey"]) {
        cell.dispatchEvent(new MouseEvent("click", { bubbles: true, [modifier]: true }));
      }

      expect(itemAction).not.toHaveBeenCalled();
    });

    it("does nothing when no itemAction is supplied", () => {
      renderRows();

      expect(() =>
        firstRowDataCells()[0].dispatchEvent(new MouseEvent("click", { bubbles: true })),
      ).not.toThrow();
    });
  });

  it("renders a row per cipher", () => {
    fixture.componentRef.setInput("ciphers", [
      cipherView({ id: "a", name: "Amazon" }),
      cipherView({ id: "b", name: "Apple ID" }),
    ]);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain("Amazon");
    expect(text).toContain("Apple ID");
  });

  describe("projected toolbar content", () => {
    /** The projected action, as it lands inside the rendered toolbar. */
    const toolbarAction = (host: ComponentFixture<unknown>) =>
      host.nativeElement.querySelector("bit-table-toolbar #toolbar-action");

    it("reaches the toolbar when it is conditional within a static slot element", () => {
      const host = TestBed.createComponent(WrappedToolbarHostComponent);
      host.detectChanges();

      expect(toolbarAction(host)).not.toBeNull();

      host.componentInstance.show.set(false);
      host.detectChanges();

      expect(toolbarAction(host)).toBeNull();
    });

    it("drops a multi-node control flow block projected as the slot itself", () => {
      const host = TestBed.createComponent(BareToolbarHostComponent);
      host.detectChanges();

      expect(toolbarAction(host)).toBeNull();
    });
  });

  describe("filtering", () => {
    it("matches everything when no filter is active", () => {
      expect(applyFilter(cipherView(), {})).toBe(true);
    });

    it("filters by cipher type for a CipherView", () => {
      const cipher = cipherView({ type: CipherType.Card });

      expect(applyFilter(cipher, { type: [CipherType.Card] })).toBe(true);
      expect(applyFilter(cipher, { type: [CipherType.Login] })).toBe(false);
    });

    it("filters by cipher type for a CipherListView, whose type is shaped differently", () => {
      const cipher = cipherListView();

      expect(applyFilter(cipher, { type: [CipherType.Login] })).toBe(true);
      expect(applyFilter(cipher, { type: [CipherType.Card] })).toBe(false);
    });

    it("filters to favorites only when the toggle is on", () => {
      expect(applyFilter(cipherView({ favorite: false }), { favorites: true })).toBe(false);
      expect(applyFilter(cipherView({ favorite: true }), { favorites: true })).toBe(true);
      // Off, the toggle must not exclude non-favorites.
      expect(applyFilter(cipherView({ favorite: false }), { favorites: false })).toBe(true);
    });

    it("filters to the My items collection only when the toggle is on", () => {
      fixture.componentRef.setInput("defaultCollectionId", "col-1");
      const mine = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-1"] as never,
      });
      const notMine = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-2"] as never,
      });

      expect(applyFilter(mine, { myItems: true })).toBe(true);
      expect(applyFilter(notMine, { myItems: true })).toBe(false);
      // Off, the toggle must not exclude anything.
      expect(applyFilter(notMine, { myItems: false })).toBe(true);
    });

    describe("vault (multi-select)", () => {
      const personal = cipherView({ organizationId: undefined });
      const orgOne = cipherView({ organizationId: "org-1" as never });
      const orgTwo = cipherView({ organizationId: "org-2" as never });

      it("matches everything when unset", () => {
        expect(applyFilter(personal, { vault: undefined })).toBe(true);
        expect(applyFilter(orgOne, { vault: undefined })).toBe(true);
      });

      it("matches everything when cleared to an empty array — the multi-select regression guard", () => {
        expect(applyFilter(personal, { vault: [] })).toBe(true);
        expect(applyFilter(orgOne, { vault: [] })).toBe(true);
      });

      it("matches a single selected value", () => {
        expect(applyFilter(orgOne, { vault: ["org-1"] })).toBe(true);
        expect(applyFilter(orgTwo, { vault: ["org-1"] })).toBe(false);
      });

      it("ORs across multiple selected values", () => {
        expect(applyFilter(orgOne, { vault: ["org-1", "org-2"] })).toBe(true);
        expect(applyFilter(orgTwo, { vault: ["org-1", "org-2"] })).toBe(true);
        expect(applyFilter(personal, { vault: ["org-1", "org-2"] })).toBe(false);
      });

      it("matches the individual vault via the MY_VAULT sentinel, alone or combined", () => {
        expect(applyFilter(personal, { vault: [MY_VAULT] })).toBe(true);
        expect(applyFilter(orgOne, { vault: [MY_VAULT] })).toBe(false);
        expect(applyFilter(personal, { vault: [MY_VAULT, "org-1"] })).toBe(true);
        expect(applyFilter(orgOne, { vault: [MY_VAULT, "org-1"] })).toBe(true);
        expect(applyFilter(orgTwo, { vault: [MY_VAULT, "org-1"] })).toBe(false);
      });
    });

    describe("sharedFolder (multi-select)", () => {
      const cipher = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-1", "col-2"] as never,
      });
      const other = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-3"] as never,
      });

      it("matches everything when unset", () => {
        expect(applyFilter(cipher, { sharedFolder: undefined })).toBe(true);
      });

      it("matches everything when cleared to an empty array — the multi-select regression guard", () => {
        expect(applyFilter(cipher, { sharedFolder: [] })).toBe(true);
        expect(applyFilter(other, { sharedFolder: [] })).toBe(true);
      });

      it("matches a single selected value", () => {
        expect(applyFilter(cipher, { sharedFolder: ["col-2"] })).toBe(true);
        expect(applyFilter(cipher, { sharedFolder: ["col-3"] })).toBe(false);
      });

      it("ORs across multiple selected values", () => {
        expect(applyFilter(cipher, { sharedFolder: ["col-3", "col-1"] })).toBe(true);
        expect(applyFilter(other, { sharedFolder: ["col-3", "col-1"] })).toBe(true);
      });
    });

    describe("folder (multi-select)", () => {
      const filed = cipherView({ folderId: "folder-1" as never });
      const filedOther = cipherView({ folderId: "folder-2" as never });
      const unfiled = cipherView({ folderId: undefined });

      it("matches everything when unset", () => {
        expect(applyFilter(filed, { folder: undefined })).toBe(true);
      });

      it("matches everything when cleared to an empty array — the multi-select regression guard", () => {
        expect(applyFilter(filed, { folder: [] })).toBe(true);
        expect(applyFilter(unfiled, { folder: [] })).toBe(true);
      });

      it("matches a single selected value", () => {
        expect(applyFilter(filed, { folder: ["folder-1"] })).toBe(true);
        expect(applyFilter(filed, { folder: ["folder-2"] })).toBe(false);
      });

      it("ORs across multiple selected values", () => {
        expect(applyFilter(filed, { folder: ["folder-1", "folder-2"] })).toBe(true);
        expect(applyFilter(filedOther, { folder: ["folder-1", "folder-2"] })).toBe(true);
      });

      it("matches unfiled items via the NO_FOLDER sentinel, alone or combined", () => {
        expect(applyFilter(unfiled, { folder: [NO_FOLDER] })).toBe(true);
        expect(applyFilter(filed, { folder: [NO_FOLDER] })).toBe(false);
        expect(applyFilter(unfiled, { folder: [NO_FOLDER, "folder-1"] })).toBe(true);
        expect(applyFilter(filed, { folder: [NO_FOLDER, "folder-1"] })).toBe(true);
        expect(applyFilter(filedOther, { folder: [NO_FOLDER, "folder-1"] })).toBe(false);
      });
    });

    it("requires every active filter to match", () => {
      const cipher = cipherView({ name: "Amazon", type: CipherType.Login, favorite: false });

      expect(applyFilter(cipher, { type: [CipherType.Login], favorites: false })).toBe(true);
      expect(applyFilter(cipher, { type: [CipherType.Login], favorites: true })).toBe(false);
    });

    it("normalizes branded CipherListView ids before comparing", () => {
      const cipher = cipherListView({
        organizationId: "org-1" as never,
        folderId: "folder-1" as never,
        collectionIds: ["col-1"] as never,
      });

      expect(applyFilter(cipher, { vault: ["org-1"] })).toBe(true);
      expect(applyFilter(cipher, { folder: ["folder-1"] })).toBe(true);
      expect(applyFilter(cipher, { sharedFolder: ["col-1"] })).toBe(true);
    });
  });

  describe("option counts", () => {
    beforeEach(() => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({ type: CipherType.Login, folderId: "folder-1" as never }),
        cipherView({ type: CipherType.Login, folderId: "folder-2" as never }),
        cipherView({ type: CipherType.Card, folderId: "folder-2" as never }),
      ]);
      fixture.detectChanges();
    });

    it("counts each option against the other active filters", () => {
      expect(bitTable().optionCount("type", CipherType.Card)).toBe(1);

      filterControl("folder").setValue(["folder-1"]);

      expect(bitTable().optionCount("type", CipherType.Card)).toBe(0);
      expect(bitTable().optionCount("type", CipherType.Login)).toBe(1);
    });

    it("ignores the chip's own selection when counting its options", () => {
      filterControl("folder").setValue(["folder-1"]);

      expect(bitTable().optionCount("folder", ["folder-2"])).toBe(2);
    });

    it("counts the shared folder and folder chips as the predicate filters them", () => {
      const ciphers = [
        cipherView({
          organizationId: "org-1" as never,
          collectionIds: ["eng"] as never,
          folderId: "folder-1" as never,
        }),
        cipherView({ organizationId: "org-1" as never, collectionIds: ["eng", "fin"] as never }),
        cipherView({
          organizationId: "org-1" as never,
          type: CipherType.Card,
          collectionIds: ["fin"] as never,
        }),
        cipherView({ collectionIds: [] as never, folderId: "folder-2" as never }),
      ];
      fixture.componentRef.setInput("ciphers", ciphers);
      fixture.detectChanges();
      filterControl("type").setValue([CipherType.Login]);
      const byPredicate = (key: string, value: unknown) =>
        ciphers.filter((cipher) => applyFilter(cipher, { type: [CipherType.Login], [key]: value }))
          .length;

      const sharedFolders = [null, ["eng"], ["fin"], ["eng", "fin"], ["legal"]];
      const folders = [null, ["folder-1"], ["folder-2"], [NO_FOLDER], ["folder-1", NO_FOLDER]];

      expect(bitTable().optionCounts("sharedFolder", sharedFolders)).toEqual(
        sharedFolders.map((value) => byPredicate("sharedFolder", value)),
      );
      expect(bitTable().optionCounts("folder", folders)).toEqual(
        folders.map((value) => byPredicate("folder", value)),
      );
    });
  });

  /**
   * Search is the one filter the predicate doesn't answer itself — it defers to `SearchService`,
   * asynchronously. These drive the real service through the search box rather than the predicate,
   * so what they assert is the behavior a client's own vault search has.
   */
  describe("search", () => {
    /** A login carrying a URI and a username, the fields only `SearchService` reaches. */
    function loginCipher(overrides: Partial<CipherView> = {}): CipherView {
      const login = new LoginView();
      login.username = "derek@example.com";
      login.uris = [Object.assign(new LoginUriView(), { uri: "https://shop.example.com" })];
      return cipherView({ login, ...overrides });
    }

    function withCiphers(ciphers: CipherViewLike[]): void {
      fixture.componentRef.setInput("ciphers", ciphers);
      fixture.detectChanges();
    }

    it("matches on name, case-insensitively", fakeAsync(() => {
      withCiphers([
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Netflix" }),
      ]);

      search("amaz");

      expect(filteredNames()).toEqual(["Amazon"]);
    }));

    it("matches on a login URI hostname", fakeAsync(() => {
      withCiphers([
        loginCipher({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Netflix" }),
      ]);

      search("shop.example");

      expect(filteredNames()).toEqual(["Amazon"]);
    }));

    it("matches on notes", fakeAsync(() => {
      withCiphers([
        cipherView({ id: "a", name: "Amazon", notes: "Shared with the ops team" }),
        cipherView({ id: "b", name: "Netflix" }),
      ]);

      search("ops team");

      expect(filteredNames()).toEqual(["Amazon"]);
    }));

    it("matches diacritic-insensitively", fakeAsync(() => {
      withCiphers([
        cipherView({ id: "a", name: "Résumé" }),
        cipherView({ id: "b", name: "Netflix" }),
      ]);

      search("resume");

      expect(filteredNames()).toEqual(["Résumé"]);
    }));

    it("requires every term to match, in any order", fakeAsync(() => {
      withCiphers([
        cipherView({ id: "a", name: "Email Work MyCompany" }),
        cipherView({ id: "b", name: "Netflix" }),
      ]);

      search("mycomp mail");

      expect(filteredNames()).toEqual(["Email Work MyCompany"]);
    }));

    it("honors a `>`-prefixed lunr query", fakeAsync(() => {
      withCiphers([
        cipherView({ id: "cipher-aa", name: "Amazon" }),
        cipherView({ id: "cipher-bb", name: "Netflix" }),
      ]);

      search(">amazon");

      expect(filteredNames()).toEqual(["Amazon"]);
    }));

    it("leaves every row visible below the searchable minimum length", fakeAsync(() => {
      withCiphers([
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Netflix" }),
      ]);

      search("a");

      expect(filteredNames()).toEqual(["Amazon", "Netflix"]);
    }));

    it("leaves every row visible for a whitespace-only term", fakeAsync(() => {
      withCiphers([
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Netflix" }),
      ]);

      search("   ");

      expect(filteredNames()).toEqual(["Amazon", "Netflix"]);
    }));

    it("composes with a chip filter", fakeAsync(() => {
      withCiphers([
        cipherView({ id: "a", name: "Amazon", type: CipherType.Login }),
        cipherView({ id: "b", name: "Amazon card", type: CipherType.Card }),
      ]);

      search("amazon");
      filterControl("type").setValue([CipherType.Card]);
      fixture.detectChanges();

      expect(filteredNames()).toEqual(["Amazon card"]);
    }));

    it("survives a failed search and keeps searching afterwards", fakeAsync(() => {
      withCiphers([
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Netflix" }),
      ]);
      jest.spyOn(searchService, "searchCiphers").mockRejectedValueOnce(new Error("search failed"));

      search("amazon");

      // A failed search filters nothing out rather than emptying the table.
      expect(filteredNames()).toEqual(["Amazon", "Netflix"]);

      // And the next one still works: `toSignal` latches an error permanently and drops its
      // subscription, so without a scoped `catchError` this read would throw instead.
      search("netflix");

      expect(filteredNames()).toEqual(["Netflix"]);
    }));

    it("keeps rows matched when a re-decryption replaces every cipher object", fakeAsync(() => {
      withCiphers([cipherView({ id: "a", name: "Amazon" })]);
      search("amazon");
      expect(filteredNames()).toEqual(["Amazon"]);

      // What `cipherListViews$` hands back after any vault change: the same ciphers as all-new
      // objects. Matches are keyed by id, so the row survives the swap instead of blanking out
      // until the search re-resolves — hence no `tick` before asserting.
      fixture.componentRef.setInput("ciphers", [cipherView({ id: "a", name: "Amazon" })]);
      fixture.detectChanges();

      expect(filteredNames()).toEqual(["Amazon"]);

      tick(SearchTextDebounceInterval);
    }));
  });

  describe("availableCipherTypes", () => {
    it("offers only the types actually present among the ciphers", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({ type: CipherType.SecureNote }),
        cipherView({ type: CipherType.Login }),
      ]);

      // Preserves cipherTypes()'s (i.e. ALL_CIPHER_TYPES's) ordering — Login before
      // SecureNote — rather than the order the ciphers happen to appear in.
      expect(component["availableCipherTypes"]()).toEqual([
        CipherType.Login,
        CipherType.SecureNote,
      ]);
    });

    it("narrows within a client-narrowed cipherTypes input", () => {
      fixture.componentRef.setInput("cipherTypes", [CipherType.Login, CipherType.Card]);
      fixture.componentRef.setInput("ciphers", [
        // Present but excluded from cipherTypes — must not show up in the menu.
        cipherView({ type: CipherType.SecureNote }),
        cipherView({ type: CipherType.Login }),
      ]);

      // Card is in cipherTypes but no cipher has it, so it's excluded too.
      expect(component["availableCipherTypes"]()).toEqual([CipherType.Login]);
    });

    it("does not narrow further once a type filter is active — the trapped-menu regression guard", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({ type: CipherType.Login }),
        cipherView({ type: CipherType.Card }),
      ]);
      fixture.detectChanges();

      expect(component["availableCipherTypes"]()).toEqual([CipherType.Login, CipherType.Card]);

      // Selecting "Login" must not strip "Card" out of the menu — that would trap the
      // user on "Login" with no way back. availableCipherTypes is derived from the
      // unfiltered `ciphers()` input, not from the table's filtered rows.
      filterControl("type").setValue([CipherType.Login]);
      fixture.detectChanges();

      expect(component["availableCipherTypes"]()).toEqual([CipherType.Login, CipherType.Card]);
    });
  });

  describe("passkeys", () => {
    /** A login with a password and, optionally, a passkey. */
    function login(
      name: string,
      { password, passkey }: { password?: string; passkey: boolean },
      overrides: Partial<CipherView> = {},
    ): CipherView {
      const loginView = new LoginView();
      loginView.password = password;
      loginView.fido2Credentials = passkey ? [new Fido2CredentialView()] : [];
      return cipherView({ id: name, name, type: CipherType.Login, login: loginView, ...overrides });
    }

    const ROWS = () => [
      login("Password and passkey", { password: "hunter2", passkey: true }),
      login("Standalone passkey", { passkey: true }),
      login("Password only", { password: "hunter2", passkey: false }),
      cipherView({ id: "card", name: "Card", type: CipherType.Card }),
      cipherView({ id: "note", name: "Note", type: CipherType.SecureNote }),
    ];

    function withRows(rows: CipherViewLike[] = ROWS()): void {
      fixture.componentRef.setInput("ciphers", rows);
      fixture.detectChanges();
    }

    /** The Type chip's options, read from the chip's own tree. */
    /** The surviving rows' names, order-free — row order is the table's concern, not the filter's. */
    function filteredSet(): string[] {
      return [...filteredNames()].sort();
    }

    function typeOptions(): FilterOptionRow[] {
      return filterMenu("type")["allOptions"]() as FilterOptionRow[];
    }

    function typeOption(value: unknown): FilterOptionRow {
      const option = typeOptions().find((o) => o.value() === value);
      if (!option) {
        throw new Error(`No Type option for ${String(value)}`);
      }
      return option;
    }

    describe("Type chip options", () => {
      it("nests Passkey under Login, labelled typePasskey", () => {
        withRows();

        const passkey = typeOption(CipherType.Login).children();
        expect(passkey.map((o) => o.value())).toEqual([PASSKEY_TYPE_FILTER]);
        expect(passkey.map((o) => o.label())).toEqual(["typePasskey"]);
      });

      it("nests nothing under the other types", () => {
        withRows();

        expect(typeOption(CipherType.Card).children()).toEqual([]);
        expect(typeOption(CipherType.SecureNote).children()).toEqual([]);
      });

      it("offers no Passkey option when the vault has no logins", () => {
        withRows([cipherView({ id: "card", name: "Card", type: CipherType.Card })]);

        expect(typeOptions().map((o) => o.value())).toEqual([CipherType.Card]);
      });

      it("keeps the type labels and the All unset label", () => {
        withRows();

        expect(typeOption(CipherType.Login).label()).toBe("typeLogin");
        expect(filterMenu("type").unsetLabel()).toBe("all");
        expect(filterMenu("type").multiple()).toBe(true);
      });
    });

    describe("filtering", () => {
      it("shows every login when Login is clicked, which selects Passkey with it", () => {
        withRows();

        filterMenu("type")["toggleOption"](typeOption(CipherType.Login));
        fixture.detectChanges();

        expect(filterControl("type").value()).toEqual([CipherType.Login, PASSKEY_TYPE_FILTER]);
        expect(filteredSet()).toEqual(
          ["Password and passkey", "Standalone passkey", "Password only"].sort(),
        );
      });

      it("shows only logins with a passkey when Passkey alone is selected", () => {
        withRows();

        filterMenu("type")["toggleOption"](typeOption(PASSKEY_TYPE_FILTER));
        fixture.detectChanges();

        expect(filterControl("type").value()).toEqual([PASSKEY_TYPE_FILTER]);
        expect(filteredSet()).toEqual(["Password and passkey", "Standalone passkey"].sort());
      });

      it("shows cards and logins with a passkey for Card + Passkey", () => {
        withRows();

        filterControl("type").setValue([CipherType.Card, PASSKEY_TYPE_FILTER]);
        fixture.detectChanges();

        expect(filteredSet()).toEqual(
          ["Password and passkey", "Standalone passkey", "Card"].sort(),
        );
      });

      it("filters a CipherListView by its passkey count", () => {
        const withPasskey = cipherListView({
          id: "a",
          name: "List passkey",
          type: { login: { fido2Credentials: [{}], hasTotp: false, totp: undefined } },
        } as never);
        const withoutPasskey = cipherListView({ id: "b", name: "List login" } as never);

        expect(applyFilter(withPasskey, { type: [PASSKEY_TYPE_FILTER] })).toBe(true);
        expect(applyFilter(withoutPasskey, { type: [PASSKEY_TYPE_FILTER] })).toBe(false);
      });
    });

    describe("option counts", () => {
      it("counts each Type option as the predicate filters it", () => {
        const rows = ROWS();
        withRows(rows);
        const pinned = [
          [CipherType.Login, PASSKEY_TYPE_FILTER],
          [PASSKEY_TYPE_FILTER],
          [CipherType.Card],
          [CipherType.SecureNote],
        ];

        expect(bitTable().optionCounts("type", pinned)).toEqual([3, 2, 1, 1]);
        expect(bitTable().optionCounts("type", pinned)).toEqual(
          pinned.map((type) => rows.filter((row) => applyFilter(row, { type })).length),
        );
      });

      it("counts the Login and Passkey rows from their subtrees", () => {
        withRows();

        const counts = filterMenu("type").optionCounts();
        expect(counts.get(typeOption(CipherType.Login))).toBe(3);
        expect(counts.get(typeOption(PASSKEY_TYPE_FILTER))).toBe(2);
        expect(counts.get(typeOption(CipherType.Card))).toBe(1);
      });

      it("counts Passkey against the other active filters", () => {
        withRows([
          login("Favorite passkey", { passkey: true }, { favorite: true }),
          login("Other passkey", { passkey: true }),
        ]);

        filterControl("favorites").setValue(true);
        fixture.detectChanges();

        expect(filterMenu("type").optionCounts().get(typeOption(PASSKEY_TYPE_FILTER))).toBe(1);
      });
    });

    describe("restoring from the URL", () => {
      it("restores a saved single-type link (?vault.type=1) as every login", async () => {
        await TestBed.inject(Router).navigateByUrl("/?vault.type=1");
        withRows();

        expect(filterControl("type").value()).toEqual([CipherType.Login]);
        expect(filteredSet()).toEqual(
          ["Password and passkey", "Standalone passkey", "Password only"].sort(),
        );
      });

      it("restores another single type (?vault.type=3)", async () => {
        await TestBed.inject(Router).navigateByUrl("/?vault.type=3");
        withRows();

        expect(filteredSet()).toEqual(["Card"].sort());
      });

      it("restores Login with its Passkey child fully selected", async () => {
        await TestBed.inject(Router).navigateByUrl("/?vault.type=1&vault.type=passkey");
        withRows();

        expect(filterControl("type").value()).toEqual([CipherType.Login, PASSKEY_TYPE_FILTER]);
        expect(filterMenu("type")["optionSelected"](typeOption(CipherType.Login))).toBe(true);
        expect(filteredSet()).toEqual(
          ["Password and passkey", "Standalone passkey", "Password only"].sort(),
        );
      });

      it("restores Passkey alone", async () => {
        await TestBed.inject(Router).navigateByUrl("/?vault.type=passkey");
        withRows();

        expect(filterControl("type").value()).toEqual([PASSKEY_TYPE_FILTER]);
        expect(filteredSet()).toEqual(["Password and passkey", "Standalone passkey"].sort());
      });
    });

    describe("row icon", () => {
      /** The glyphs of the labelled icons in the named row's name cell, in DOM order. */
      function rowIcons(name: string): string[] {
        const row = (
          Array.from(fixture.nativeElement.querySelectorAll("bit-row")) as HTMLElement[]
        ).find((el) => el.textContent?.includes(name));
        if (!row) {
          throw new Error(`No row named ${name}`);
        }
        const nameCell = row.querySelector("bit-cell")!;
        return Array.from(nameCell.querySelectorAll("bit-icon[aria-label]")).map(
          (icon) => Array.from(icon.classList).find((c) => c.startsWith("bwi-")) ?? "",
        );
      }

      it("shows the passkey icon, labelled, on a login with a passkey", () => {
        withRows([login("Password and passkey", { password: "hunter2", passkey: true })]);

        const icon = fixture.nativeElement.querySelector("bit-icon.bwi-passkey") as HTMLElement;
        expect(icon).not.toBeNull();
        expect(icon.getAttribute("aria-label")).toBe("typePasskey");
        expect(icon.getAttribute("role")).toBe("img");
        expect(icon.classList).toContain("tw-text-muted");
      });

      it("shows the passkey icon on a standalone passkey", () => {
        withRows([login("Standalone passkey", { passkey: true })]);

        expect(fixture.nativeElement.querySelector("bit-icon.bwi-passkey")).not.toBeNull();
      });

      it("shows no passkey icon on items without one", () => {
        withRows([
          login("Password only", { password: "hunter2", passkey: false }),
          cipherView({ id: "card", name: "Card", type: CipherType.Card }),
        ]);

        expect(fixture.nativeElement.querySelector("bit-row")).not.toBeNull();
        expect(fixture.nativeElement.querySelector("bit-icon.bwi-passkey")).toBeNull();
      });

      it("orders the icons business, passkey, attachment, favorite", () => {
        const attachment = new AttachmentView();
        withRows([
          login(
            "Everything",
            { password: "hunter2", passkey: true },
            {
              organizationId: "org-1" as never,
              favorite: true,
              attachments: [attachment],
            },
          ),
        ]);

        expect(rowIcons("Everything")).toEqual([
          "bwi-business",
          "bwi-passkey",
          "bwi-paperclip",
          "bwi-star-f",
        ]);
      });
    });
  });

  describe("disabled filter chips", () => {
    describe("Favorites", () => {
      it("is disabled with a tooltip when no cipher is a favorite", () => {
        fixture.componentRef.setInput("ciphers", [cipherView({ favorite: false })]);

        expect(component["noFavorites"]()).toBe(true);
        expect(component["favoritesDisabledTooltip"]()).toBe("favoritesFilterTooltip");
      });

      it("is enabled with an empty tooltip when at least one cipher is a favorite", () => {
        fixture.componentRef.setInput("ciphers", [cipherView({ favorite: true })]);

        expect(component["noFavorites"]()).toBe(false);
        // Empty, not just falsy — the chip treats only an empty string as "no reason".
        expect(component["favoritesDisabledTooltip"]()).toBe("");
      });
    });

    describe("My folders", () => {
      it("is disabled with a tooltip when there are no folders", () => {
        fixture.componentRef.setInput("folders", []);

        expect(component["noFolders"]()).toBe(true);
        expect(component["foldersDisabledTooltip"]()).toBe("foldersFilterTooltip");
      });

      it("is enabled with an empty tooltip when there is at least one folder", () => {
        fixture.componentRef.setInput("folders", [{ id: "folder-1", name: "Work" } as FolderView]);

        expect(component["noFolders"]()).toBe(false);
        expect(component["foldersDisabledTooltip"]()).toBe("");
      });
    });

    describe("My items", () => {
      it("is disabled with a tooltip when no cipher belongs to the My items collection", () => {
        fixture.componentRef.setInput("defaultCollectionId", "col-1");
        fixture.componentRef.setInput("ciphers", [
          cipherView({ organizationId: "org-1" as never, collectionIds: ["col-2"] as never }),
        ]);

        expect(component["noMyItems"]()).toBe(true);
        expect(component["myItemsDisabledTooltip"]()).toBe("myItemsFilterTooltip");
      });

      it("is enabled with an empty tooltip when a cipher belongs to the My items collection", () => {
        fixture.componentRef.setInput("defaultCollectionId", "col-1");
        fixture.componentRef.setInput("ciphers", [
          cipherView({ organizationId: "org-1" as never, collectionIds: ["col-1"] as never }),
        ]);

        expect(component["noMyItems"]()).toBe(false);
        expect(component["myItemsDisabledTooltip"]()).toBe("");
      });
    });

    describe("Shared folders", () => {
      it("is disabled with a tooltip when no cipher belongs to an organization", () => {
        fixture.componentRef.setInput("ciphers", [cipherView({ organizationId: undefined })]);

        expect(component["noSharedFolderOptions"]()).toBe(true);
        expect(component["sharedFolderDisabledTooltip"]()).toBe("sharedFolderFilterTooltip");
      });

      it("is disabled with a tooltip when org ciphers exist but no collections are provided", () => {
        fixture.componentRef.setInput("ciphers", [
          cipherView({ organizationId: "org-1" as never }),
        ]);
        fixture.componentRef.setInput("collections", []);

        expect(component["noSharedFolderOptions"]()).toBe(true);
        expect(component["sharedFolderDisabledTooltip"]()).toBe("sharedFolderFilterTooltip");
      });

      it("is enabled with an empty tooltip when org ciphers exist and collections are provided", () => {
        fixture.componentRef.setInput("ciphers", [
          cipherView({ organizationId: "org-1" as never }),
        ]);
        fixture.componentRef.setInput("collections", [
          { id: "col-1", name: "Engineering", organizationId: "org-1" } as CollectionView,
        ]);

        expect(component["noSharedFolderOptions"]()).toBe(false);
        // Empty, not just falsy — the chip treats only an empty string as "no reason".
        expect(component["sharedFolderDisabledTooltip"]()).toBe("");
      });
    });
  });

  describe("showMyItems", () => {
    it("shows only on an organization's All vault items page, when it has a My items collection", () => {
      fixture.componentRef.setInput("defaultCollectionId", "col-1");

      fixture.componentRef.setInput("scope", {
        type: VaultScopeType.Organization,
        organizationId: "org-1",
      });
      expect(component["showMyItems"]()).toBe(true);

      fixture.componentRef.setInput("scope", {
        type: VaultScopeType.Organization,
        organizationId: "org-1",
        collectionId: "col-1",
      });
      expect(component["showMyItems"]()).toBe(false);

      // Outside an organization scope.
      fixture.componentRef.setInput("scope", { type: VaultScopeType.MyVault });
      expect(component["showMyItems"]()).toBe(false);

      fixture.componentRef.setInput("scope", {
        type: VaultScopeType.Organization,
        organizationId: "org-1",
      });
      fixture.componentRef.setInput("defaultCollectionId", undefined);
      expect(component["showMyItems"]()).toBe(false);
    });

    it("shows for an owner or admin exempt from the policy, as long as their org has a My items collection", () => {
      fixture.componentRef.setInput("orgRequiresDataOwnership", false);
      fixture.componentRef.setInput("defaultCollectionId", "col-1");
      fixture.componentRef.setInput("scope", {
        type: VaultScopeType.Organization,
        organizationId: "org-1",
      });

      expect(component["showMyItems"]()).toBe(true);
    });
  });

  describe("vaults present in the rows", () => {
    beforeEach(() => {
      fixture.componentRef.setInput("organizations", [
        { id: "org-1", name: "Acme corporation", enabled: true } as Organization,
        { id: "org-2", name: "Contoso", enabled: true } as Organization,
      ]);
    });

    describe("chip options", () => {
      it("includes all organizations regardless of which hold ciphers", () => {
        fixture.componentRef.setInput("ciphers", [
          cipherView({ id: "a", organizationId: undefined }),
          cipherView({ id: "b", organizationId: "org-2" as never }),
        ]);

        expect(component["sortedOrganizations"]().map((o) => o.id)).toEqual(["org-1", "org-2"]);
      });

      it("hides a disabled organization, and stops counting it toward the Vault chip", () => {
        fixture.componentRef.setInput("organizations", [
          { id: "org-1", name: "Acme corporation", enabled: true } as Organization,
          { id: "org-2", name: "Contoso", enabled: false } as Organization,
        ]);
        // Scoping to the enabled org suppresses the My vault option, so one vault remains.
        fixture.componentRef.setInput("scopedOrganizationId", "org-1" as never);

        expect(component["sortedOrganizations"]().map((o) => o.id)).toEqual(["org-1"]);
        expect(component["showVaults"]()).toBe(false);
      });

      it("keeps the Vault column when the only organization is disabled", () => {
        fixture.componentRef.setInput("organizations", [
          { id: "org-2", name: "Contoso", enabled: false } as Organization,
        ]);
        fixture.componentRef.setInput("ciphers", [
          cipherView({ id: "a", organizationId: "org-2" as never }),
        ]);

        // The chip has nothing to offer, but the disabled org still owns rows that need a label.
        expect(component["showVaults"]()).toBe(false);
        expect(component["showVaultColumn"]()).toBe(true);
        expect(component["visibleColumns"]()).toContain("vault");
      });

      it("offers My vault when every cipher is organization-owned but the view is unscoped", () => {
        fixture.componentRef.setInput("ciphers", [
          cipherView({ id: "a", organizationId: "org-1" as never }),
          cipherView({ id: "b", organizationId: "org-2" as never }),
        ]);

        expect(component["showMyVaultOption"]()).toBe(true);
      });

      it("offers My vault when some cipher is individually owned", () => {
        fixture.componentRef.setInput("ciphers", [
          cipherView({ id: "a", organizationId: undefined }),
          cipherView({ id: "b", organizationId: "org-1" as never }),
        ]);

        expect(component["showMyVaultOption"]()).toBe(true);
      });

      it("offers My vault when the vault is empty and not org-scoped", () => {
        fixture.componentRef.setInput("ciphers", []);

        expect(component["showMyVaultOption"]()).toBe(true);
      });

      it("omits My vault in the empty-vault fallback when scoped to an organization", () => {
        fixture.componentRef.setInput("ciphers", []);
        fixture.componentRef.setInput("scopedOrganizationId", "org-1");

        expect(component["showMyVaultOption"]()).toBe(false);
      });

      it("omits My vault in the empty-vault fallback when the org requires data ownership", () => {
        fixture.componentRef.setInput("ciphers", []);
        fixture.componentRef.setInput("orgRequiresDataOwnership", true);

        expect(component["showMyVaultOption"]()).toBe(false);
      });
    });

    describe("My vault items outside the scope", () => {
      beforeEach(() => {
        fixture.componentRef.setInput("organizations", [
          { id: "org-1", name: "Acme corporation", enabled: true } as Organization,
        ]);
        fixture.componentRef.setInput("ciphers", [
          cipherView({ id: "a", organizationId: "org-1" as never }),
        ]);
        fixture.componentRef.setInput("scopedOrganizationId", "org-1" as never);
        fixture.componentRef.setInput("scope", {
          type: VaultScopeType.Organization,
          organizationId: "org-1",
        });
        fixture.componentRef.setInput("orgRequiresDataOwnership", true);
      });

      it("hides the Vault chip on an org page when My vault is empty", () => {
        expect(component["showMyVaultOption"]()).toBe(false);
        expect(component["showVaults"]()).toBe(false);
      });

      it("hides the Vault chip on an org page without data ownership, whose nav keeps My vault", () => {
        fixture.componentRef.setInput("orgRequiresDataOwnership", false);
        fixture.componentRef.setInput("myVaultItemCount", 3);

        expect(component["showVaults"]()).toBe(false);
      });

      it("keeps the Vault chip and its My vault option, without adding the Vault column", () => {
        fixture.componentRef.setInput("myVaultItemCount", 3);

        expect(component["showMyVaultOption"]()).toBe(true);
        expect(component["showVaults"]()).toBe(true);
        expect(component["showVaultColumn"]()).toBe(false);
      });

      it("counts My vault from the account's items, not the rows", () => {
        expect(component["myVaultOptionCount"]()).toBeUndefined();

        fixture.componentRef.setInput("myVaultItemCount", 3);

        expect(component["myVaultOptionCount"]()).toBe(3);
      });

      it("sends a My vault pick to All items and clears it from the chip", () => {
        fixture.componentRef.setInput("myVaultItemCount", 3);
        const navigate = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
        fixture.detectChanges();

        filterMenu("vault").setValue([MY_VAULT, "org-1"]);
        fixture.detectChanges();

        expect(navigate).toHaveBeenCalledWith(["/vault"], {
          queryParams: { "vault.vault": MY_VAULT },
        });
        // The table's own URL sync never writes the pick onto this page.
        const urlSyncs = navigate.mock.calls.filter(([commands]) => commands.length === 0);
        expect(
          urlSyncs.map(([, extras]) => extras?.queryParams?.["vault.vault"]),
        ).not.toContainEqual(expect.arrayContaining([MY_VAULT]));
        expect(filterControl("vault").value()).toEqual(["org-1"]);
      });

      it("leaves a My vault pick alone when the page can show it", () => {
        fixture.componentRef.setInput("scopedOrganizationId", undefined);
        fixture.componentRef.setInput("scope", { type: VaultScopeType.AllItems });
        fixture.componentRef.setInput("myVaultItemCount", 1);
        fixture.componentRef.setInput("ciphers", [
          cipherView({ id: "a", organizationId: undefined }),
          cipherView({ id: "b", organizationId: "org-1" as never }),
        ]);
        const navigate = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
        fixture.detectChanges();

        filterMenu("vault").setValue([MY_VAULT]);
        fixture.detectChanges();

        expect(navigate).not.toHaveBeenCalledWith(["/vault"], expect.anything());
        expect(filterControl("vault").value()).toEqual([MY_VAULT]);
      });
    });

    describe("chip option icon tiles", () => {
      it("tints the My vault option with the user's avatar color", () => {
        expect(component["myVaultFilterTile"]()).toEqual({
          icon: "bwi-user",
          color: "#175ddc",
        });
      });

      it("gives each organization the tile its product tier earns", () => {
        fixture.componentRef.setInput("organizations", [
          {
            id: "org-1",
            name: "Acme corporation",
            enabled: true,
            productTierType: ProductTierType.Enterprise,
          } as Organization,
          {
            id: "org-2",
            name: "Contoso",
            enabled: true,
            productTierType: ProductTierType.Families,
          } as Organization,
        ]);

        const tiles = component["organizationTiles"]();

        expect(tiles.get("org-1")?.variant).toBe("purple");
        expect(tiles.get("org-2")?.variant).toBe("teal");
      });

      it("keeps the tile identity stable across reads so the filter menu is not re-dirtied", () => {
        expect(component["organizationTiles"]()).toBe(component["organizationTiles"]());
        expect(component["myVaultFilterTile"]()).toBe(component["myVaultFilterTile"]());
      });
    });

    describe("visibleColumns", () => {
      it("drops the Vault column when there is one organization and no personal vault option", () => {
        fixture.componentRef.setInput("organizations", [
          { id: "org-1", name: "Acme corporation", enabled: true } as Organization,
        ]);
        // Scoping to the org suppresses the My vault option, leaving nothing to distinguish.
        fixture.componentRef.setInput("scopedOrganizationId", "org-1" as never);

        expect(component["visibleColumns"]()).not.toContain("vault");
      });

      it("keeps every configured column when the rows span vaults", () => {
        fixture.componentRef.setInput("ciphers", [
          cipherView({ id: "a", organizationId: undefined }),
          cipherView({ id: "b", organizationId: "org-1" as never }),
        ]);

        expect(component["visibleColumns"]()).toEqual(component["displayedColumns"]());
      });

      it("leaves the configured column set untouched", () => {
        fixture.componentRef.setInput("ciphers", [cipherView({ organizationId: undefined })]);

        expect(component["displayedColumns"]()).toContain("vault");
      });
    });
  });

  describe("showSharedFolders", () => {
    it("is false when no organizations are provided, regardless of cipher ownership", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({ id: "a", organizationId: undefined }),
        cipherView({ id: "b", organizationId: undefined }),
      ]);

      expect(component["showSharedFolders"]()).toBe(false);
      expect(component["visibleColumns"]()).not.toContain("sharedFolders");
    });

    it("is true when organizations are provided", () => {
      fixture.componentRef.setInput("organizations", [
        { id: "org-1", name: "Acme corporation", enabled: true } as Organization,
      ]);

      expect(component["showSharedFolders"]()).toBe(true);
      expect(component["visibleColumns"]()).toContain("sharedFolders");
    });

    /**
     * Unlike the vault column, the shared folders chip does not require org-owned ciphers to be
     * visible — organizations alone determine visibility, so the chip stays stable as rows filter.
     */
    it("is false when org-owned ciphers exist but no organizations are provided", () => {
      fixture.componentRef.setInput("organizations", []);
      fixture.componentRef.setInput("ciphers", [
        cipherView({ organizationId: "org-unknown" as never }),
      ]);

      expect(component["showSharedFolders"]()).toBe(false);
    });

    it("is false when no organizations are provided and there are no ciphers", () => {
      fixture.componentRef.setInput("ciphers", []);

      expect(component["showSharedFolders"]()).toBe(false);
    });
  });

  describe("on a folder's own page", () => {
    beforeEach(() => {
      fixture.componentRef.setInput("scope", {
        type: VaultScopeType.Folder,
        folderId: "7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a",
      });
    });

    it("drops the My folders column, which would only repeat the folder", () => {
      expect(component["visibleColumns"]()).not.toContain("myFolders");
    });

    it("shows the My folders column on every other page", () => {
      fixture.componentRef.setInput("scope", { type: VaultScopeType.AllItems });

      expect(component["visibleColumns"]()).toContain("myFolders");
    });

    it("drops the My folders chip", () => {
      fixture.detectChanges();

      expect(() => filterControl("folder")).toThrow(
        'No FilterControl registered under key "folder"',
      );
    });
  });

  describe("host-provided column (VAULT_ITEM_COLUMN)", () => {
    const ROWS = () => [
      cipherView({ id: "a", name: "Amazon" }),
      cipherView({ id: "b", name: "Bank" }),
      cipherView({ id: "c", name: "Cloud" }),
    ];

    let hostFixture: ComponentFixture<ItemColumnHostComponent>;

    afterEach(() => {
      itemColumn = undefined;
    });

    /** Renders the host with `column` provided and the rows loaded. */
    function renderHost(column: VaultItemColumn): void {
      itemColumn = column;
      hostFixture = TestBed.createComponent(ItemColumnHostComponent);
      hostFixture.componentInstance.ciphers.set(ROWS());
      hostFixture.detectChanges();
    }

    function hostComponent(): VaultItemsTableComponent<CipherViewLike> {
      return hostFixture.debugElement.query(By.directive(VaultItemsTableComponent))
        .componentInstance;
    }

    function hostTable(): BitTableV2Component<
      CipherViewLike,
      VaultItemsTableColumn,
      VaultItemsTableFilters
    > {
      return hostFixture.debugElement.query(By.directive(BitTableV2Component)).componentInstance;
    }

    /** The cell instances the column stamped, in row order. */
    function cells(): HTMLElement[] {
      return Array.from(hostFixture.nativeElement.querySelectorAll("test-item-column-cell"));
    }

    /** Every column header's text, in display order. The i18n double echoes the key. */
    function headers(): string[] {
      return Array.from(hostFixture.nativeElement.querySelectorAll('[role="columnheader"]')).map(
        (header) => (header as HTMLElement).textContent?.trim() ?? "",
      );
    }

    function hostSortedNames(): string[] {
      return hostTable()
        .sorted()
        .map((cipher) => cipher.name);
    }

    /**
     * Lets a pending resolution land: the request is delivered on a microtask, and the ranks
     * resolve through `toObservable`, which flushes on the pass after.
     */
    async function settle(): Promise<void> {
      hostFixture.detectChanges();
      await Promise.resolve();
      hostFixture.detectChanges();
      hostFixture.detectChanges();
    }

    it("has only the built-in columns when nothing provides one", () => {
      fixture.componentRef.setInput("ciphers", ROWS());
      fixture.detectChanges();

      expect(component["visibleColumns"]()).toEqual(
        component["displayedColumns"]().filter((c) => c !== "vault" && c !== "sharedFolders"),
      );
      expect(fixture.nativeElement.querySelectorAll("test-item-column-cell")).toHaveLength(0);
    });

    it("leaves the column out while visible$ is false", () => {
      renderHost(itemColumnDouble({ visible$: () => of(false) }));

      expect(hostComponent()["visibleColumns"]()).not.toContain("status");
      expect(headers()).not.toContain("Status");
      expect(cells()).toHaveLength(0);
    });

    it("leaves the column out when visible$ fails", () => {
      renderHost(itemColumnDouble({ visible$: () => throwError(() => new Error("boom")) }));

      expect(hostComponent()["visibleColumns"]()).not.toContain("status");
    });

    it("asks visible$ again after a failure when the scope changes", () => {
      const visible$ = jest
        .fn()
        .mockReturnValueOnce(throwError(() => new Error("boom")))
        .mockReturnValue(of(true));
      itemColumn = itemColumnDouble({ visible$ });
      hostFixture = TestBed.createComponent(ItemColumnHostComponent);
      hostFixture.componentInstance.scope.set(ALL_ITEMS_SCOPE);
      hostFixture.detectChanges();
      expect(hostComponent()["visibleColumns"]()).not.toContain("status");

      hostFixture.componentInstance.organizations.set([{ id: "org-1" } as Organization]);
      hostFixture.detectChanges();

      expect(hostComponent()["visibleColumns"]()).toContain("status");
    });

    it("shows the provider's label as the header and renders the cell once per row", () => {
      renderHost(itemColumnDouble());

      expect(headers()).toContain("Status");
      expect(cells().map((cell) => cell.textContent?.trim())).toEqual(["Amazon", "Bank", "Cloud"]);
    });

    it("uses the provider's key, ahead of the actions column", () => {
      renderHost(itemColumnDouble());

      const columns = hostComponent()["visibleColumns"]();
      expect(columns).toContain("status");
      expect(columns.indexOf("status" as VaultItemsTableColumn)).toBe(
        columns.indexOf("actions") - 1,
      );
    });

    it("hands visible$ the scope and organizations, and asks again when either changes", () => {
      const visible$ = jest.fn(() => of(true));
      const organization = { id: "org-1", name: "Acme corporation" } as Organization;
      const orgScope: VaultScope = {
        type: VaultScopeType.Organization,
        organizationId: "org-1" as never,
      };
      itemColumn = itemColumnDouble({ visible$ });
      hostFixture = TestBed.createComponent(ItemColumnHostComponent);
      hostFixture.componentInstance.scope.set(ALL_ITEMS_SCOPE);
      hostFixture.detectChanges();

      expect(visible$).toHaveBeenLastCalledWith({ vault: ALL_ITEMS_SCOPE, organizations: [] });

      hostFixture.componentInstance.organizations.set([organization]);
      hostFixture.detectChanges();
      expect(visible$).toHaveBeenLastCalledWith({
        vault: ALL_ITEMS_SCOPE,
        organizations: [organization],
      });

      hostFixture.componentInstance.scope.set(orgScope);
      hostFixture.detectChanges();
      expect(visible$).toHaveBeenLastCalledWith({
        vault: orgScope,
        organizations: [organization],
      });
    });

    it("throws in dev mode when the key matches a built-in column", () => {
      itemColumn = itemColumnDouble({ key: "name" });

      expect(() => TestBed.createComponent(ItemColumnHostComponent).detectChanges()).toThrow(
        /matches a built-in vault table column/,
      );
    });

    describe("sorting", () => {
      /** Cloud leads, Amazon follows, and Bank has no rank. */
      const RANKS = (): ReadonlyMap<CipherId, number> =>
        new Map([
          ["c" as CipherId, 0],
          ["a" as CipherId, 1],
        ]);

      /** The column's header, by its label. */
      function statusHeader(): HTMLElement {
        return Array.from<HTMLElement>(
          hostFixture.nativeElement.querySelectorAll('[role="columnheader"]'),
        ).find((header) => header.textContent?.trim() === "Status")!;
      }

      it("is not sortable without sortRanks$", () => {
        renderHost(itemColumnDouble());

        expect(statusHeader().querySelector("button")).toBeNull();
      });

      it("is sortable with sortRanks$", () => {
        renderHost(itemColumnDouble({ sortRanks$: () => of(RANKS()) }));

        expect(statusHeader().querySelector("button")).not.toBeNull();
      });

      it("asks the provider nothing until the column is sorted", async () => {
        const sortRanks$ = jest.fn(() => of(RANKS()));
        renderHost(itemColumnDouble({ sortRanks$ }));
        await settle();

        expect(sortRanks$).not.toHaveBeenCalled();
      });

      it("orders rows by the provider's rank, unranked rows last", async () => {
        renderHost(itemColumnDouble({ sortRanks$: () => of(RANKS()) }));

        hostTable().sort.set({ column: "status" as VaultItemsTableColumn, direction: "asc" });
        await settle();

        expect(hostSortedNames()).toEqual(["Cloud", "Amazon", "Bank"]);
      });

      it("moves unranked rows to the top when sorted descending", async () => {
        renderHost(itemColumnDouble({ sortRanks$: () => of(RANKS()) }));

        hostTable().sort.set({ column: "status" as VaultItemsTableColumn, direction: "desc" });
        await settle();

        expect(hostSortedNames()).toEqual(["Bank", "Amazon", "Cloud"]);
      });

      it("re-sorts when the provider emits new ranks", async () => {
        const ranks$ = new Subject<ReadonlyMap<CipherId, number>>();
        renderHost(itemColumnDouble({ sortRanks$: () => ranks$ }));

        hostTable().sort.set({ column: "status" as VaultItemsTableColumn, direction: "asc" });
        await settle();
        ranks$.next(RANKS());
        await settle();
        expect(hostSortedNames()).toEqual(["Cloud", "Amazon", "Bank"]);

        ranks$.next(new Map([["b" as CipherId, 0]]));
        await settle();
        expect(hostSortedNames()).toEqual(["Bank", "Amazon", "Cloud"]);
      });

      it("calls sortRanks$ as a method, so an implementation can read `this`", async () => {
        class ClassBasedColumn implements VaultItemColumn {
          private readonly ranks = RANKS();
          readonly key = "status";
          readonly label = "Status";
          readonly component = ItemColumnCellStubComponent;
          visible$() {
            return of(true);
          }
          sortRanks$() {
            return of(this.ranks);
          }
        }
        renderHost(new ClassBasedColumn());

        hostTable().sort.set({ column: "status" as VaultItemsTableColumn, direction: "asc" });
        await settle();

        expect(hostSortedNames()).toEqual(["Cloud", "Amazon", "Bank"]);
      });

      it("keeps every row, in name order, when the provider's ranks fail", async () => {
        renderHost(itemColumnDouble({ sortRanks$: () => throwError(() => new Error("boom")) }));

        hostTable().sort.set({ column: "status" as VaultItemsTableColumn, direction: "asc" });
        await settle();

        expect(hostSortedNames()).toEqual(["Amazon", "Bank", "Cloud"]);
      });
    });
  });

  describe("resolving display names", () => {
    beforeEach(() => {
      fixture.componentRef.setInput("organizations", [
        { id: "org-1", name: "Acme corporation", enabled: true } as Organization,
      ]);
      fixture.componentRef.setInput("collections", [
        { id: "col-1", name: "Operations" } as CollectionView,
        { id: "col-2", name: "Engineering" } as CollectionView,
      ]);
      fixture.componentRef.setInput("folders", [{ id: "folder-1", name: "Work" } as FolderView]);
    });

    it("labels the individual vault when a cipher has no organization", () => {
      expect(component["vaultName"](cipherView({ organizationId: undefined }))).toBe("myVault");
    });

    it("resolves an organization name", () => {
      expect(component["vaultName"](cipherView({ organizationId: "org-1" as never }))).toBe(
        "Acme corporation",
      );
    });

    it("falls back when the organization is unknown to the caller", () => {
      expect(component["vaultName"](cipherView({ organizationId: "org-x" as never }))).toBe(
        "organization",
      );
    });

    /** Puts the fixture in the table first, so this reads the memoized lists rather than the fallback. */
    function chipsFor(cipher: CipherView) {
      fixture.componentRef.setInput("ciphers", [cipher]);
      fixture.detectChanges();
      return {
        sharedFolders: component["sharedFolderChips"](cipher),
        folders: component["folderChips"](cipher),
      };
    }

    it("resolves shared folder chips and drops unknown ids", () => {
      const cipher = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-2", "col-unknown"] as never,
      });

      expect(chipsFor(cipher).sharedFolders).toEqual([
        { id: "col-2", label: "Engineering", variant: "subtle", startIcon: "bwi-shared-folder" },
      ]);
    });

    it("orders shared folder chips by name rather than by collectionIds order", () => {
      const cipher = cipherView({
        organizationId: "org-1" as never,
        // Ids whose names are reverse-alphabetical, so traversing them as given would fail this.
        collectionIds: ["col-1", "col-2"] as never,
      });

      expect(chipsFor(cipher).sharedFolders.map((chip) => chip.label)).toEqual([
        "Engineering",
        "Operations",
      ]);
    });

    it("labels a nested shared folder chip by its own name, without its parent path", () => {
      fixture.componentRef.setInput("collections", [
        { id: "col-3", name: "Engineering/Backend" } as CollectionView,
      ]);
      const cipher = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-3"] as never,
      });

      expect(chipsFor(cipher).sharedFolders.map((chip) => chip.label)).toEqual(["Backend"]);
    });

    it("resolves the folder as a single-entry chip list", () => {
      expect(chipsFor(cipherView({ folderId: "folder-1" as never })).folders).toEqual([
        { id: "folder-1", label: "Work", variant: "subtle", startIcon: "bwi-folder" },
      ]);
      expect(chipsFor(cipherView({ folderId: undefined })).folders).toEqual([]);
    });
  });

  describe("filtering from a membership chip", () => {
    beforeEach(() => {
      fixture.componentRef.setInput("organizations", [
        { id: "org-1", name: "Acme", enabled: true } as Organization,
      ]);
      fixture.componentRef.setInput("collections", [
        { id: "col-1", name: "Operations" } as CollectionView,
        { id: "col-2", name: "Engineering" } as CollectionView,
      ]);
      fixture.componentRef.setInput("folders", [{ id: "folder-1", name: "Work" } as FolderView]);
    });

    /** A rendered membership chip, found by the name it displays. */
    function chipButton(name: string) {
      const chip = fixture.debugElement
        .queryAll(By.css("bit-chip-group button[bit-chip-action]"))
        .find((candidate) => candidate.nativeElement.textContent.trim() === name);
      if (!chip) {
        throw new Error(`No membership chip rendered for "${name}"`);
      }
      return chip.nativeElement as HTMLButtonElement;
    }

    it("narrows the Shared folders filter to the activated chip", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({
          organizationId: "org-1" as never,
          collectionIds: ["col-2"] as never,
        }),
      ]);
      fixture.detectChanges();

      chipButton("Engineering").click();
      fixture.detectChanges();

      expect(filterControl("sharedFolder").value()).toEqual(["col-2"]);
    });

    it("narrows the My folders filter to the activated chip", () => {
      fixture.componentRef.setInput("ciphers", [cipherView({ folderId: "folder-1" as never })]);
      fixture.detectChanges();

      chipButton("Work").click();
      fixture.detectChanges();

      expect(filterControl("folder").value()).toEqual(["folder-1"]);
    });

    /**
     * The chips are multi-select, so adding would also be defensible — replacing is the design
     * decision: activating a chip means "show me this folder", not "and this one too".
     */
    it("replaces the chip's existing selection rather than adding to it", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({
          organizationId: "org-1" as never,
          collectionIds: ["col-2"] as never,
        }),
      ]);
      fixture.detectChanges();

      filterControl("sharedFolder").setValue(["col-1"]);
      component["filterTo"](bitTable(), "sharedFolder", { id: "col-2", label: "Engineering" });

      expect(filterControl("sharedFolder").value()).toEqual(["col-2"]);
    });

    it("leaves the other filters untouched", () => {
      fixture.componentRef.setInput("ciphers", [cipherView({ folderId: "folder-1" as never })]);
      fixture.detectChanges();

      filterControl("search").setValue("amazon");
      filterControl("type").setValue([CipherType.Login]);
      component["filterTo"](bitTable(), "folder", { id: "folder-1", label: "Work" });

      expect(filterControl("search").value()).toBe("amazon");
      expect(filterControl("type").value()).toEqual([CipherType.Login]);
    });

    /**
     * A chip announces only its own membership name, so the group carries the column's name to
     * say what the collection of them is.
     */
    it("names the chip group after its column", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({
          organizationId: "org-1" as never,
          collectionIds: ["col-2"] as never,
          folderId: "folder-1" as never,
        }),
      ]);
      fixture.detectChanges();

      const groups = fixture.debugElement
        .queryAll(By.css("bit-chip-group [role='group']"))
        .map((group) => group.nativeElement.getAttribute("aria-label"));

      expect(groups).toEqual(["sharedFolders", "myFolders"]);
    });
  });

  describe("multi-select chip seeding from a scalar (URL param normalization)", () => {
    // When a multi-select chip is seeded from a single URL query param, the router decodes
    // it as a scalar string rather than an array. setValue() must normalize it so the chip
    // is active and filters correctly.

    beforeEach(() => {
      fixture.componentRef.setInput("organizations", [
        { id: "org-1", name: "Acme", enabled: true } as Organization,
        // Two orgs ensure the Vault chip renders via the multiple-vaults path.
        { id: "org-2", name: "Contoso", enabled: true } as Organization,
      ]);
      fixture.componentRef.setInput("collections", [
        { id: "col-1", name: "Engineering", organizationId: "org-1" } as CollectionView,
      ]);
      fixture.componentRef.setInput("folders", [{ id: "folder-1", name: "Work" } as FolderView]);
      fixture.componentRef.setInput("ciphers", [
        cipherView({
          id: "a",
          name: "Match",
          organizationId: "org-1" as never,
          collectionIds: ["col-1"] as never,
          folderId: "folder-1" as never,
        }),
        cipherView({
          id: "b",
          name: "No match",
          organizationId: undefined,
          collectionIds: [] as never,
        }),
      ]);
      fixture.detectChanges();
    });

    it("vault chip seeded with a scalar string filters correctly", () => {
      filterControl("vault").setValue("org-1");
      fixture.detectChanges();

      expect(filterControl("vault").active()).toBe(true);
      expect(filteredNames()).toEqual(["Match"]);
    });

    it("sharedFolder chip seeded with a scalar string filters correctly", () => {
      filterControl("sharedFolder").setValue("col-1");
      fixture.detectChanges();

      expect(filterControl("sharedFolder").active()).toBe(true);
      expect(filteredNames()).toEqual(["Match"]);
    });

    it("folder chip seeded with a scalar string filters correctly", () => {
      filterControl("folder").setValue("folder-1");
      fixture.detectChanges();

      expect(filterControl("folder").active()).toBe(true);
      expect(filteredNames()).toEqual(["Match"]);
    });
  });

  describe("grouping shared folders", () => {
    /** Builds `count` collections, split across "org-1" and "org-2", each with a distinct name. */
    function manyCollections(count: number): CollectionView[] {
      return Array.from(
        { length: count },
        (_, i) =>
          ({
            id: `col-${i}`,
            name: `Collection ${String(i).padStart(2, "0")}`,
            organizationId: i % 2 === 0 ? "org-1" : "org-2",
          }) as CollectionView,
      );
    }

    beforeEach(() => {
      fixture.componentRef.setInput("organizations", [
        { id: "org-1", name: "Acme corporation", enabled: true } as Organization,
        { id: "org-2", name: "Contoso", enabled: true } as Organization,
      ]);
    });

    it("does not group at the threshold (10 collections)", () => {
      fixture.componentRef.setInput("collections", manyCollections(10));

      expect(component["groupSharedFolders"]()).toBe(false);
    });

    it("groups once past the threshold (11 collections)", () => {
      fixture.componentRef.setInput("collections", manyCollections(11));

      expect(component["groupSharedFolders"]()).toBe(true);
    });

    it("assigns each collection to its owning organization's group", () => {
      fixture.componentRef.setInput("collections", manyCollections(11));

      const groups = component["groupedSharedFolders"]();
      const acme = groups.find((g: { organizationId: string }) => g.organizationId === "org-1");
      const contoso = groups.find((g: { organizationId: string }) => g.organizationId === "org-2");

      expect(acme?.collections.map((c) => c.value)).toEqual([
        "col-0",
        "col-2",
        "col-4",
        "col-6",
        "col-8",
        "col-10",
      ]);
      expect(contoso?.collections.map((c) => c.value)).toEqual([
        "col-1",
        "col-3",
        "col-5",
        "col-7",
        "col-9",
      ]);
    });

    it("sorts groups by organization name and collections by name within each group", () => {
      fixture.componentRef.setInput("collections", [
        { id: "col-b", name: "B collection", organizationId: "org-2" } as CollectionView,
        { id: "col-a", name: "A collection", organizationId: "org-2" } as CollectionView,
        ...manyCollections(9),
      ]);

      const groups = component["groupedSharedFolders"]();

      expect(groups.map((g: { name: string }) => g.name)).toEqual(["Acme corporation", "Contoso"]);
      const contoso = groups.find((g: { organizationId: string }) => g.organizationId === "org-2");
      expect(contoso?.collections.map((c) => c.label)).toEqual([
        "A collection",
        "B collection",
        "Collection 01",
        "Collection 03",
        "Collection 05",
        "Collection 07",
      ]);
    });

    it("falls back to the localized 'organization' label when a collection's org is unknown", () => {
      fixture.componentRef.setInput("collections", [
        ...manyCollections(10),
        { id: "col-orphan", name: "Orphan", organizationId: "org-unknown" } as CollectionView,
      ]);

      const groups = component["groupedSharedFolders"]();
      const orphanGroup = groups.find(
        (g: { organizationId: string }) => g.organizationId === "org-unknown",
      );

      expect(orphanGroup?.name).toBe("organization");
    });

    it("builds nested shared folders recursively regardless of input order", () => {
      const parent = { id: "parent", name: "Engineering" } as CollectionView;
      const child = { id: "child", name: "Engineering/Backend" } as CollectionView;
      const grandchild = {
        id: "grandchild",
        name: "Engineering/Backend/Infrastructure",
      } as CollectionView;

      const result = component["buildNestedSharedFolders"]([grandchild, parent, child]);

      expect(result).toEqual([
        {
          value: "parent",
          label: "Engineering",
          options: [
            {
              value: "child",
              label: "Backend",
              options: [
                {
                  value: "grandchild",
                  label: "Infrastructure",
                  options: [],
                },
              ],
            },
          ],
        },
      ]);
    });

    it("labels a nested collection by its own name when its parent is unavailable", () => {
      const collection = { id: "child", name: "Engineering/Backend" } as CollectionView;

      expect(component["buildNestedSharedFolders"]([collection])).toEqual([
        { value: "child", label: "Backend", options: [] },
      ]);
    });

    it("nests a descendant under its nearest existing ancestor when an intermediate parent is unavailable", () => {
      const parent = { id: "parent", name: "Engineering" } as CollectionView;
      const descendant = {
        id: "descendant",
        name: "Engineering/Backend/Infrastructure",
      } as CollectionView;

      expect(component["buildNestedSharedFolders"]([parent, descendant])).toEqual([
        {
          value: "parent",
          label: "Engineering",
          options: [
            {
              value: "descendant",
              label: "Infrastructure",
              options: [],
            },
          ],
        },
      ]);
    });

    it("never nests collections belonging to different organizations together", () => {
      const orgAParent = {
        id: "org-a-parent",
        organizationId: "org-a",
        name: "Finance",
      } as CollectionView;
      const orgBChild = {
        id: "org-b-child",
        organizationId: "org-b",
        name: "Finance/Reports",
      } as CollectionView;

      expect(component["buildNestedSharedFolders"]([orgAParent, orgBChild])).toEqual([
        { value: "org-a-parent", label: "Finance", options: [] },
        { value: "org-b-child", label: "Reports", options: [] },
      ]);
    });

    it("returns top-level collections spanning multiple organizations in one global alphabetical order, not clustered by organization", () => {
      const zeta = { id: "zeta", organizationId: "org-a", name: "Zeta" } as CollectionView;
      const alpha = { id: "alpha", organizationId: "org-a", name: "Alpha" } as CollectionView;
      const beta = { id: "beta", organizationId: "org-b", name: "Beta" } as CollectionView;

      const result = component["buildNestedSharedFolders"]([zeta, alpha, beta]);

      expect(result.map((o) => o.value)).toEqual(["alpha", "beta", "zeta"]);
    });

    describe("rendering the nested tree", () => {
      /**
       * A shared folder option by value, read from the chip's own option tree — data-driven
       * options are plain rows, never stamped as `bit-filter-option` components.
       */
      function findOption(value: string): FilterOptionRow {
        const option = (filterMenu("sharedFolder")["allOptions"]() as FilterOptionRow[]).find(
          (o) => o.value() === value,
        );
        if (!option) {
          throw new Error(`No option found for value ${value}`);
        }
        return option;
      }

      it("nests a rendered option under its parent, flat (ungrouped) list", () => {
        fixture.componentRef.setInput("collections", [
          { id: "parent", name: "Engineering", organizationId: "org-1" } as CollectionView,
          { id: "child", name: "Engineering/Backend", organizationId: "org-1" } as CollectionView,
        ]);
        fixture.detectChanges();

        expect(component["groupSharedFolders"]()).toBe(false);
        expect(
          findOption("parent")
            .children()
            .map((c) => c.value()),
        ).toEqual(["child"]);
      });

      it("nests a rendered option under its bit-filter-section, grouped by organization", () => {
        fixture.componentRef.setInput("collections", [
          ...manyCollections(9),
          { id: "parent", name: "Engineering", organizationId: "org-1" } as CollectionView,
          { id: "child", name: "Engineering/Backend", organizationId: "org-1" } as CollectionView,
        ]);
        fixture.detectChanges();

        expect(component["groupSharedFolders"]()).toBe(true);
        const section = fixture.debugElement
          .queryAll(By.directive(FilterSectionComponent))
          .map((el) => el.componentInstance as FilterSectionComponent)
          .find((s) => s.label() === "Acme corporation");

        expect(section?.children().map((o) => o.value())).toContain("parent");
        expect(section?.children().map((o) => o.value())).not.toContain("child");
        expect(
          findOption("parent")
            .children()
            .map((c) => c.value()),
        ).toEqual(["child"]);
      });
    });
  });

  describe("nesting My folders", () => {
    it("builds nested folders recursively regardless of input order", () => {
      const parent = { id: "parent", name: "Travel" } as FolderView;
      const child = { id: "child", name: "Travel/Flights" } as FolderView;
      const grandchild = {
        id: "grandchild",
        name: "Travel/Flights/Domestic",
      } as FolderView;

      const result = component["buildNestedFolders"]([grandchild, parent, child]);

      expect(result).toEqual([
        {
          value: "parent",
          label: "Travel",
          options: [
            {
              value: "child",
              label: "Flights",
              options: [
                {
                  value: "grandchild",
                  label: "Domestic",
                  options: [],
                },
              ],
            },
          ],
        },
      ]);
    });

    it("keeps a nested folder's full path as its name when its parent is unavailable", () => {
      const folder = { id: "child", name: "Travel/Flights" } as FolderView;

      expect(component["buildNestedFolders"]([folder])).toEqual([
        { value: "child", label: "Travel/Flights", options: [] },
      ]);
    });

    it("nests a rendered option under its parent", () => {
      fixture.componentRef.setInput("folders", [
        { id: "parent", name: "Travel" } as FolderView,
        { id: "child", name: "Travel/Flights" } as FolderView,
      ]);
      fixture.detectChanges();

      const parentOption = (filterMenu("folder")["allOptions"]() as FilterOptionRow[]).find(
        (o) => o.value() === "parent",
      );

      expect(parentOption?.children().map((c) => c.value())).toEqual(["child"]);
    });
  });

  describe("sorting synthetic columns", () => {
    beforeEach(() => {
      fixture.componentRef.setInput("organizations", [
        { id: "org-1", name: "Acme corporation", enabled: true } as Organization,
      ]);
      fixture.componentRef.setInput("collections", [
        { id: "col-1", name: "Operations" } as CollectionView,
        { id: "col-2", name: "Engineering" } as CollectionView,
      ]);
      fixture.componentRef.setInput("folders", [
        { id: "folder-1", name: "Work" } as FolderView,
        { id: "folder-2", name: "Finance" } as FolderView,
      ]);
    });

    it("orders the vault column by resolved name, not by id", () => {
      // "Acme corporation" sorts before "myVault" — comparing raw ids would not produce this.
      const organization = cipherView({ organizationId: "org-1" as never });
      const personal = cipherView({ organizationId: undefined });

      expect(component["sortByVault"](organization, personal)).toBeLessThan(0);
      expect(component["sortByVault"](personal, organization)).toBeGreaterThan(0);
    });

    it("orders shared folders by their first resolved name", () => {
      const engineering = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-2"] as never,
      });
      const operations = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-1"] as never,
      });

      expect(component["sortBySharedFolders"](engineering, operations)).toBeLessThan(0);
    });

    it("orders shared folders by the alphabetically first collection, not the first id", () => {
      // Both are in Operations; only the second is also in Engineering, which should decide it.
      const operationsOnly = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-1"] as never,
      });
      const alsoEngineering = cipherView({
        organizationId: "org-1" as never,
        collectionIds: ["col-1", "col-2"] as never,
      });

      expect(component["sortBySharedFolders"](alsoEngineering, operationsOnly)).toBeLessThan(0);
    });

    it("sorts rows with no membership after named ones", () => {
      const withFolder = cipherView({ folderId: "folder-1" as never });
      const without = cipherView({ folderId: undefined });

      expect(component["sortByFolders"](without, withFolder)).toBeGreaterThan(0);
      expect(component["sortByFolders"](withFolder, without)).toBeLessThan(0);
      expect(component["sortByFolders"](without, without)).toBe(0);
    });
  });

  describe("row order", () => {
    /** The names of the rows the table renders, post-sort. */
    function sortedNames(): string[] {
      return bitTable()
        ["rows"]()
        .map((cipher) => cipher.name);
    }

    it("orders rows by name whatever order the host passes them in", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({ id: "c", name: "Zoom" }),
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Netflix" }),
      ]);
      fixture.detectChanges();

      expect(filteredNames()).toEqual(["Amazon", "Netflix", "Zoom"]);
    });

    /** Two rows in the same folder plus one unfiled — enough to see both the tie and the sentinel. */
    function setUpFolderSort(): void {
      fixture.componentRef.setInput("folders", [{ id: "folder-1", name: "Work" } as FolderView]);
      fixture.componentRef.setInput("ciphers", [
        cipherView({ id: "c", name: "Zoom", folderId: "folder-1" as never }),
        cipherView({ id: "b", name: "Netflix", folderId: undefined }),
        cipherView({ id: "a", name: "Amazon", folderId: "folder-1" as never }),
      ]);
      fixture.detectChanges();
    }

    it("leaves ties on a synthetic column in name order", () => {
      setUpFolderSort();

      bitTable().sort.set({ column: "myFolders", direction: "asc" });
      fixture.detectChanges();

      // The two Work rows tie, so `sortByFolders` returns 0 and the stable sort keeps them in
      // name order; the unfiled row sorts last.
      expect(sortedNames()).toEqual(["Amazon", "Zoom", "Netflix"]);
    });

    it("moves rows with no membership to the top when the column sorts descending", () => {
      setUpFolderSort();

      bitTable().sort.set({ column: "myFolders", direction: "desc" });
      fixture.detectChanges();

      expect(sortedNames()).toEqual(["Netflix", "Amazon", "Zoom"]);
    });
  });

  describe("empty states", () => {
    /** The empty state's action button — "Clear search" or "Clear all", whichever state renders it. */
    function actionButton() {
      return fixture.debugElement.query(By.css('button[slot="button"]'));
    }

    it("explains that no items match the search term when there is data", fakeAsync(() => {
      fixture.componentRef.setInput("ciphers", [cipherView({ name: "Amazon" })]);
      fixture.detectChanges();

      // Drives the search box the table adopts automatically under the reserved `search` key.
      search("no-such-item");

      expect(fixture.nativeElement.textContent).toContain("noItemsMatchSearchTerm");
    }));

    it("explains that no items match the active chip filters", () => {
      fixture.componentRef.setInput("ciphers", [cipherView({ type: CipherType.Login })]);
      fixture.detectChanges();

      filterControl("type").setValue([CipherType.Card]);
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain("noItemsMatchSelectedFilters");
    });

    it("relays the host's scope input to explain a genuinely empty vault", () => {
      fixture.componentRef.setInput("ciphers", []);
      fixture.componentRef.setInput("scope", { type: "myVault" });
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain("noItemsInMyVault");
    });

    it("clears the search term when the Clear search button is clicked", fakeAsync(() => {
      fixture.componentRef.setInput("ciphers", [cipherView({ name: "Amazon" })]);
      fixture.detectChanges();

      search("no-such-item");

      actionButton().nativeElement.click();
      fixture.detectChanges();

      expect(filterControl("search").value()).toBe("");
    }));

    it("clears chip filters when the Clear all button is clicked", () => {
      fixture.componentRef.setInput("ciphers", [cipherView({ type: CipherType.Login })]);
      fixture.detectChanges();

      filterControl("type").setValue([CipherType.Card]);
      fixture.detectChanges();

      actionButton().nativeElement.click();
      fixture.detectChanges();

      expect(filterControl("type").value()).toBeUndefined();
    });

    // A truthy search term always wins the empty-state priority (see the component's
    // `emptyVaultState`), so this exercises `clearChipFilters` directly rather than through a
    // Clear all click — there is no state in which both buttons render at once.
    it("clearChipFilters leaves the search control's value untouched", () => {
      fixture.componentRef.setInput("ciphers", [cipherView({ type: CipherType.Login })]);
      fixture.detectChanges();

      filterControl("type").setValue([CipherType.Login]);
      filterControl("search").setValue("amazon");
      fixture.detectChanges();

      component["clearChipFilters"](bitTable());
      fixture.detectChanges();

      expect(filterControl("type").value()).toBeUndefined();
      expect(filterControl("search").value()).toBe("amazon");
    });
  });

  it("always applies the flex fill host classes", () => {
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.classList).toContain("tw-flex");
    expect(host.classList).toContain("tw-flex-col");
    expect(host.classList).toContain("tw-flex-1");
    expect(host.classList).toContain("tw-min-h-0");
  });

  describe("batch bar selection source", () => {
    function selectionModel() {
      const model = bitTable().selectionModel();
      if (!model) {
        throw new Error("No selection model — the table should always configure selection");
      }
      return model;
    }

    function batchBarIds(): (string | undefined)[] {
      return batchBar.selected().map((item) => item.cipher?.id as string | undefined);
    }

    it("registers a source once the view initializes", () => {
      fixture.detectChanges();

      expect(batchBar.source()).toBeDefined();
    });

    it("never selects a cipher that failed to decrypt", () => {
      const healthy = cipherView({ id: "a", name: "Amazon" });
      const failed = cipherView({ id: "b", name: "Apple ID", decryptionFailure: true });
      fixture.componentRef.setInput("ciphers", [healthy, failed]);
      fixture.detectChanges();

      // Covers select-all too: the model scopes it to the selectable rows.
      selectionModel().select(healthy, failed);
      fixture.detectChanges();

      expect(batchBarIds()).toEqual(["a"]);
    });

    it("never selects a PAM-gated (partial) cipher", () => {
      const healthy = cipherView({ id: "a", name: "Amazon" });
      const gated = cipherView({ id: "b", name: "Prod DB", partial: true });
      fixture.componentRef.setInput("ciphers", [healthy, gated]);
      fixture.detectChanges();

      selectionModel().select(healthy, gated);
      fixture.detectChanges();

      expect(batchBarIds()).toEqual(["a"]);
    });

    it("wraps a selected cipher as a VaultItem on the batch bar", () => {
      const amazon = cipherView({ id: "a", name: "Amazon" });
      fixture.componentRef.setInput("ciphers", [amazon]);
      fixture.detectChanges();

      selectionModel().select(amazon);
      fixture.detectChanges();

      expect(batchBar.selected()).toEqual([{ cipher: amazon }]);
    });

    it("propagates every selected row, so bulk actions see the whole selection", () => {
      const rows = [
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Apple ID" }),
      ];
      fixture.componentRef.setInput("ciphers", rows);
      fixture.detectChanges();

      selectionModel().select(...rows);
      fixture.detectChanges();

      expect(batchBarIds()).toEqual(["a", "b"]);
    });

    it("drops a deselected row rather than accumulating", () => {
      const amazon = cipherView({ id: "a", name: "Amazon" });
      const apple = cipherView({ id: "b", name: "Apple ID" });
      fixture.componentRef.setInput("ciphers", [amazon, apple]);
      fixture.detectChanges();

      selectionModel().select(amazon, apple);
      fixture.detectChanges();
      selectionModel().deselect(amazon);
      fixture.detectChanges();

      expect(batchBarIds()).toEqual(["b"]);
    });

    it("empties the batch bar when the table's selection is cleared", () => {
      const amazon = cipherView({ id: "a", name: "Amazon" });
      fixture.componentRef.setInput("ciphers", [amazon]);
      fixture.detectChanges();

      selectionModel().select(amazon);
      fixture.detectChanges();
      selectionModel().clear();
      fixture.detectChanges();

      expect(batchBar.selected()).toEqual([]);
    });

    it("clears the table's checkboxes when the batch bar clears the source", () => {
      const amazon = cipherView({ id: "a", name: "Amazon" });
      fixture.componentRef.setInput("ciphers", [amazon]);
      fixture.detectChanges();

      selectionModel().select(amazon);
      fixture.detectChanges();
      expect(selectionModel().count()).toBe(1);

      batchBar.source()!.clear();
      fixture.detectChanges();

      expect(selectionModel().count()).toBe(0);
      expect(batchBar.selected()).toEqual([]);
    });

    // The header checkbox is a user-mutated DOM node, and Angular writes a binding only when its
    // value changes — so these assert the rendered `input`, not just the model aggregates.
    describe("header checkbox DOM", () => {
      const header = (): HTMLInputElement =>
        fixture.nativeElement.querySelector('bit-header-row input[type="checkbox"]');

      const setRows = (count: number) => {
        fixture.componentRef.setInput(
          "ciphers",
          Array.from({ length: count }, (_, i) => cipherView({ id: `c${i}`, name: `Item ${i}` })),
        );
        fixture.detectChanges();
      };

      it("unchecks when a capped select-all is cleared from the batch bar", () => {
        setRows(MAX_SELECTION_COUNT + 1);

        header().click();
        fixture.detectChanges();
        expect(selectionModel().count()).toBe(MAX_SELECTION_COUNT);

        batchBar.source()!.clear();
        fixture.detectChanges();

        expect(header().checked).toBe(false);
        expect(header().indeterminate).toBe(false);
      });

      it("checks when select-all runs from a partial selection", () => {
        setRows(6);

        const firstRow: HTMLInputElement = fixture.nativeElement.querySelector(
          "bit-row input[data-selection-input]",
        );
        firstRow.click();
        fixture.detectChanges();
        expect(header().indeterminate).toBe(true);

        header().click();
        fixture.detectChanges();

        expect(selectionModel().count()).toBe(6);
        expect(header().checked).toBe(true);
        expect(header().indeterminate).toBe(false);
      });
    });

    it("keeps the batch bar in agreement after rows are re-emitted", () => {
      fixture.componentRef.setInput("ciphers", [cipherView({ id: "a", name: "Amazon" })]);
      fixture.detectChanges();

      selectionModel().select(bitTable().filtered()[0]);
      fixture.detectChanges();
      expect(batchBarIds()).toEqual(["a"]);

      // A fresh decrypt of the same cipher — a new reference carrying the same id.
      fixture.componentRef.setInput("ciphers", [cipherView({ id: "a", name: "Amazon" })]);
      fixture.detectChanges();

      const selectedRows = selectionModel().selected();
      expect(batchBar.selected()).toEqual(selectedRows.map((cipher) => ({ cipher })));
      expect(batchBarIds()).toEqual(["a"]);
    });

    it("re-points the selection at the new row objects when rows are re-emitted", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Apple ID" }),
      ]);
      fixture.detectChanges();

      selectionModel().select(bitTable().filtered()[0]);
      fixture.detectChanges();

      // A background sync hands the table all-new references for the same ciphers.
      fixture.componentRef.setInput("ciphers", [
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Apple ID" }),
      ]);
      fixture.detectChanges();

      // Without reconciliation the selection holds detached objects: the checkbox reads unchecked
      // while the bar still reports the row.
      const row = bitTable().filtered()[0];
      expect(selectionModel().isSelected(row)).toBe(true);
      expect(batchBarIds()).toEqual(["a"]);
    });

    it("drops a selected row that is gone after a re-emit", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Apple ID" }),
      ]);
      fixture.detectChanges();

      selectionModel().select(...bitTable().filtered());
      fixture.detectChanges();
      expect(batchBarIds()).toEqual(["a", "b"]);

      // "Amazon" was deleted elsewhere, so the sync re-emits without it.
      fixture.componentRef.setInput("ciphers", [cipherView({ id: "b", name: "Apple ID" })]);
      fixture.detectChanges();

      expect(batchBarIds()).toEqual(["b"]);
    });

    it("does not clear a new selection on subsequent renders", () => {
      const amazon = cipherView({ id: "a", name: "Amazon" });
      fixture.componentRef.setInput("ciphers", [amazon]);
      fixture.detectChanges();

      selectionModel().select(amazon);
      fixture.detectChanges();
      fixture.detectChanges();

      expect(selectionModel().count()).toBe(1);
      expect(batchBarIds()).toEqual(["a"]);
    });

    it("selects only the rows surviving the active filter when select-all is used", () => {
      fixture.componentRef.setInput("ciphers", [
        cipherView({ id: "a", name: "Amazon", type: CipherType.Login }),
        cipherView({ id: "b", name: "Visa", type: CipherType.Card }),
      ]);
      fixture.detectChanges();

      filterControl("type").setValue([CipherType.Card]);
      fixture.detectChanges();

      selectionModel().toggleAll();
      fixture.detectChanges();

      expect(batchBarIds()).toEqual(["b"]);
    });

    it("caps the selection itself at MAX_SELECTION_COUNT", () => {
      const many = Array.from({ length: MAX_SELECTION_COUNT + 25 }, (_, i) =>
        cipherView({ id: `cipher-${i}`, name: `Item ${String(i).padStart(4, "0")}` }),
      );
      fixture.componentRef.setInput("ciphers", many);
      fixture.detectChanges();

      selectionModel().toggleAll();
      fixture.detectChanges();

      expect(selectionModel().count()).toBe(MAX_SELECTION_COUNT);
      expect(batchBar.selected().length).toBe(MAX_SELECTION_COUNT);
    });

    it("reports a partial header when the cap stops select-all short", () => {
      const many = Array.from({ length: MAX_SELECTION_COUNT + 25 }, (_, i) =>
        cipherView({ id: `cipher-${i}`, name: `Item ${String(i).padStart(4, "0")}` }),
      );
      fixture.componentRef.setInput("ciphers", many);
      fixture.detectChanges();

      selectionModel().toggleAll();
      fixture.detectChanges();

      expect(selectionModel().allSelected()).toBe(false);
      expect(selectionModel().indeterminate()).toBe(true);
    });

    it("clears from the partial header at the cap", () => {
      const many = Array.from({ length: MAX_SELECTION_COUNT + 25 }, (_, i) =>
        cipherView({ id: `cipher-${i}`, name: `Item ${String(i).padStart(4, "0")}` }),
      );
      fixture.componentRef.setInput("ciphers", many);
      fixture.detectChanges();

      selectionModel().toggleAll();
      fixture.detectChanges();
      selectionModel().toggleAll();
      fixture.detectChanges();

      expect(selectionModel().count()).toBe(0);
    });

    it("caps in display order when the sort is reversed", () => {
      const many = Array.from({ length: MAX_SELECTION_COUNT + 25 }, (_, i) =>
        cipherView({ id: `cipher-${i}`, name: `Item ${String(i).padStart(4, "0")}` }),
      );
      fixture.componentRef.setInput("ciphers", many);
      fixture.detectChanges();

      bitTable().sort.set({ column: "name", direction: "desc" });
      fixture.detectChanges();

      selectionModel().toggleAll();
      fixture.detectChanges();

      const expected = [...many]
        .sort((a, b) => b.name.localeCompare(a.name))
        .slice(0, MAX_SELECTION_COUNT)
        .map((cipher) => cipher.id);
      expect(
        selectionModel()
          .selected()
          .map((cipher) => cipher.id)
          .sort(),
      ).toEqual(expected.sort());
    });

    it("clears a capped select-all on the next toggle", () => {
      const many = Array.from({ length: MAX_SELECTION_COUNT + 25 }, (_, i) =>
        cipherView({ id: `cipher-${i}`, name: `Item ${String(i).padStart(4, "0")}` }),
      );
      fixture.componentRef.setInput("ciphers", many);
      fixture.detectChanges();

      selectionModel().toggleAll();
      fixture.detectChanges();
      selectionModel().toggleAll();
      fixture.detectChanges();

      expect(selectionModel().count()).toBe(0);
      expect(batchBar.selected().length).toBe(0);
    });

    it("disables unselected row checkboxes once the selection is full", () => {
      // A cap small enough that a rejected row lands inside the virtual-scroll window.
      (component as unknown as { selection: SelectionConfig<CipherViewLike> }).selection = {
        multiple: true,
        max: 2,
      };
      fixture.componentRef.setInput(
        "ciphers",
        Array.from({ length: 4 }, (_, i) => cipherView({ id: `cipher-${i}`, name: `Item ${i}` })),
      );
      fixture.detectChanges();

      const boxes = () =>
        fixture.debugElement
          .queryAll(By.css("input[data-selection-input]"))
          .map((d) => d.nativeElement as HTMLInputElement);

      boxes()[0].click();
      fixture.detectChanges();
      boxes()[1].click();
      fixture.detectChanges();
      expect(selectionModel().count()).toBe(2);

      expect(boxes()[2].disabled).toBe(true);
      expect(boxes()[3].disabled).toBe(true);
      expect(boxes()[0].disabled).toBe(false);
      expect(boxes()[1].disabled).toBe(false);

      boxes()[0].click();
      fixture.detectChanges();
      expect(boxes()[2].disabled).toBe(false);
    });

    it("omits the header select-all in single-select mode", () => {
      (component as unknown as { selection: SelectionConfig<CipherViewLike> }).selection = {
        multiple: false,
      };
      fixture.componentRef.setInput("ciphers", [
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Apple ID" }),
      ]);
      fixture.detectChanges();

      const all = fixture.debugElement.queryAll(By.css("input[type=checkbox]"));
      const rowBoxes = fixture.debugElement.queryAll(By.css("input[data-selection-input]"));

      expect(rowBoxes.length).toBe(2);
      expect(all.length).toBe(rowBoxes.length);
    });

    it("holds a bottom margin only while the bar is showing", () => {
      const amazon = cipherView({ id: "a", name: "Amazon" });
      fixture.componentRef.setInput("ciphers", [amazon]);
      fixture.detectChanges();

      const host = () => fixture.nativeElement as HTMLElement;

      expect(host().style.marginBottom).toBe("0px");

      selectionModel().select(amazon);
      fixture.detectChanges();

      // Assert space is held rather than the figure, which BULK_BAR_CLEARANCE is free to tune.
      expect(parseInt(host().style.marginBottom, 10)).toBeGreaterThan(0);

      selectionModel().clear();
      fixture.detectChanges();

      expect(host().style.marginBottom).toBe("0px");
    });

    it("excludes a selected item from the batch bar when a filter hides it", () => {
      const favorited = cipherView({ id: "a", name: "Amazon", favorite: true });
      const notFavorited = cipherView({ id: "b", name: "Apple ID", favorite: false });
      fixture.componentRef.setInput("ciphers", [favorited, notFavorited]);
      fixture.detectChanges();

      // Select the favorited item.
      selectionModel().select(bitTable().filtered()[0]);
      fixture.detectChanges();
      expect(batchBarIds()).toEqual(["a"]);

      // Activate the Favorites chip — "Apple ID" is now filtered out of the visible rows.
      filterControl("favorites").setValue(true);
      fixture.detectChanges();

      // Simulate unfavoriting: the item's `favorite` flips to false in the ciphers input,
      // which causes it to be filtered out of the visible rows.
      const unfavorited = cipherView({ id: "a", name: "Amazon", favorite: false });
      fixture.componentRef.setInput("ciphers", [unfavorited, notFavorited]);
      fixture.detectChanges();

      // The item is no longer visible, so the batch bar must not count it.
      expect(batchBarIds()).toEqual([]);
    });

    it("deregisters its source when the table is destroyed", () => {
      fixture.detectChanges();
      expect(batchBar.source()).toBeDefined();

      fixture.destroy();

      expect(batchBar.source()).toBeUndefined();
    });
  });

  describe("filters coachmark", () => {
    it("spotlights the filter anchor while the filters step is active", () => {
      fixture.detectChanges();
      expect(popoverService.open).not.toHaveBeenCalled();

      activeStepId.set("filters");
      fixture.detectChanges();

      expect(popoverService.open).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ spotlight: true, position: "left-start" }),
      );
    });

    it("anchors to the inline chips when the filter button is not rendered", () => {
      fixture.detectChanges();
      const toolbar = fixture.debugElement.query(By.directive(BitTableToolbarComponent))
        .componentInstance as BitTableToolbarComponent;
      const chips = new ElementRef(document.createElement("div"));
      Object.assign(toolbar, { filterButton: signal(undefined), filterChips: signal(chips) });

      activeStepId.set("filters");
      fixture.detectChanges();

      const anchor = popoverService.open.mock.calls[0][1] as Signal<ElementRef>;
      expect(anchor()).toBe(chips);
    });

    it("closes the popover when the step ends", () => {
      const ref = mock<PopoverRef>();
      popoverService.open.mockReturnValue(ref);
      activeStepId.set("filters");
      fixture.detectChanges();

      activeStepId.set(null);
      fixture.detectChanges();

      expect(ref.close).toHaveBeenCalled();
    });
  });

  describe("contributed filter (VAULT_ITEM_FILTER)", () => {
    const OPTIONS: VaultItemFilterOption[] = [
      { id: "privileged", name: "Privileged", icon: "bwi-key" },
      { id: "pending", name: "Pending", icon: "bwi-clock" },
    ];

    const ROWS = () => [
      cipherView({ id: "a", name: "Amazon" }),
      cipherView({ id: "b", name: "Bank" }),
      cipherView({ id: "c", name: "Cloud" }),
    ];

    /** Privileged admits Amazon; Pending admits Bank and Cloud. */
    const MATCHES = (): ReadonlyMap<string, ReadonlySet<CipherId>> =>
      new Map([
        ["privileged", new Set(["a" as CipherId])],
        ["pending", new Set(["b" as CipherId, "c" as CipherId])],
      ]);

    let hostFixture: ComponentFixture<ItemFilterHostComponent>;
    let matches: Subject<ReadonlyMap<string, ReadonlySet<CipherId>>>;
    let matches$: jest.Mock;

    beforeEach(() => {
      matches = new Subject();
      matches$ = jest.fn(() => matches);
    });

    afterEach(() => {
      itemFilter = undefined;
    });

    /** A filter keyed `state` offering {@link OPTIONS}, with `overrides` applied. */
    function itemFilterDouble(overrides: Partial<VaultItemFilter> = {}): VaultItemFilter {
      return {
        key: "state",
        label: "State label",
        options$: of(OPTIONS),
        matches$,
        ...overrides,
      };
    }

    /** Renders the host with `filter` provided and the rows loaded. */
    function renderHost(
      filter: VaultItemFilter = itemFilterDouble(),
      initialFilterValues?: Record<string, unknown>,
    ): void {
      itemFilter = filter;
      hostFixture = TestBed.createComponent(ItemFilterHostComponent);
      hostFixture.componentInstance.ciphers.set(ROWS());
      if (initialFilterValues != null) {
        hostFixture.componentInstance.initialFilterValues.set(
          initialFilterValues as Partial<VaultItemsTableFilters>,
        );
      }
      hostFixture.detectChanges();
      hostFixture.detectChanges();
    }

    function hostTable(): BitTableV2Component<
      CipherViewLike,
      VaultItemsTableColumn,
      VaultItemsTableFilters
    > {
      return hostFixture.debugElement.query(By.directive(BitTableV2Component)).componentInstance;
    }

    function hostControl(key: string): FilterControl | undefined {
      return hostTable()
        .filterControls()
        .find((c) => c.key() === key);
    }

    function hostNames(): string[] {
      return hostTable()
        .filtered()
        .map((cipher) => cipher.name);
    }

    function hostKeys(): string[] {
      return hostTable()
        .filterControls()
        .map((c) => c.key());
    }

    /**
     * Lets a pending resolution land: the request is delivered on a microtask, and the matches
     * resolve through `toObservable`, which flushes on the pass after.
     */
    async function settle(): Promise<void> {
      hostFixture.detectChanges();
      await Promise.resolve();
      hostFixture.detectChanges();
      hostFixture.detectChanges();
    }

    /** Selects `optionIds` on the chip and delivers {@link MATCHES}. */
    async function select(optionIds: string[] | string): Promise<void> {
      hostControl("state")!.setValue(optionIds);
      await settle();
      matches.next(MATCHES());
      hostFixture.detectChanges();
    }

    it("offers no chip and leaves the rows alone when nothing provides a filter", () => {
      fixture.componentRef.setInput("ciphers", ROWS());
      fixture.detectChanges();

      expect(
        bitTable()
          .filterControls()
          .map((c) => c.key()),
      ).not.toContain("controlledAccess");
      expect(filteredNames()).toEqual(["Amazon", "Bank", "Cloud"]);
    });

    it("offers no chip when the filter has no options", () => {
      renderHost(itemFilterDouble({ options$: of([]) }));

      expect(hostKeys()).not.toContain("state");
    });

    it("renders a chip under the provider's key and label, with its options", () => {
      renderHost();

      expect(hostControl("state")).toBeDefined();
      expect(hostFixture.nativeElement.textContent).toContain("State label");
      const table = hostFixture.debugElement.query(By.directive(VaultItemsTableComponent))
        .componentInstance as VaultItemsTableComponent<CipherViewLike>;
      expect(table["contributedOptions"]().map((o) => o.id)).toEqual(["privileged", "pending"]);
      expect(hostNames()).toEqual(["Amazon", "Bank", "Cloud"]);
    });

    it("stores the selection in the URL as vault.<key>", async () => {
      renderHost();
      const navigate = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);

      hostControl("state")!.setValue(["privileged"]);
      hostFixture.detectChanges();

      expect(navigate).toHaveBeenCalledWith(
        [],
        expect.objectContaining({
          queryParams: expect.objectContaining({ "vault.state": ["privileged"] }),
        }),
      );
    });

    it("throws in dev mode when the key is a built-in key", () => {
      itemFilter = itemFilterDouble({ key: "folder" });

      expect(() => TestBed.createComponent(ItemFilterHostComponent).detectChanges()).toThrow(
        /"folder" is reserved by the vault table/,
      );
    });

    it("renders no contributed chip and asks nothing for a built-in key outside dev mode", async () => {
      // `isDevMode()` reads the `ngDevMode` global; `false` is what a production build sees.
      const global = globalThis as { ngDevMode?: unknown };
      const devMode = global.ngDevMode;
      global.ngDevMode = false;
      try {
        renderHost(itemFilterDouble({ key: "folder", label: "Clash" }));
      } finally {
        global.ngDevMode = devMode;
      }

      hostControl("folder")!.setValue(["privileged"]);
      await settle();

      expect(hostFixture.nativeElement.textContent).not.toContain("Clash");
      expect(matches$).not.toHaveBeenCalled();
    });

    it("asks nothing while the chip is untouched", async () => {
      renderHost();
      await settle();

      hostFixture.componentInstance.ciphers.set(ROWS());
      await settle();

      expect(matches$).not.toHaveBeenCalled();
    });

    it("asks once for a selection restored from initialFilterValues", async () => {
      renderHost(itemFilterDouble(), { state: ["privileged"] });
      await settle();

      expect(matches$).toHaveBeenCalledTimes(1);
      matches.next(MATCHES());
      hostFixture.detectChanges();
      expect(hostNames()).toEqual(["Amazon"]);
    });

    it("asks once for a selection restored from the URL", async () => {
      await TestBed.inject(Router).navigateByUrl("/?vault.state=pending");
      renderHost();
      await settle();

      expect(matches$).toHaveBeenCalledTimes(1);
      matches.next(MATCHES());
      hostFixture.detectChanges();
      expect(hostNames()).toEqual(["Bank", "Cloud"]);
    });

    it("narrows the rows to the selected option", async () => {
      renderHost();

      await select(["privileged"]);

      expect(hostNames()).toEqual(["Amazon"]);
    });

    it("admits a row matching any selected option", async () => {
      renderHost();

      await select(["privileged", "pending"]);
      expect(hostNames()).toEqual(["Amazon", "Bank", "Cloud"]);

      hostControl("state")!.setValue(["pending"]);
      hostFixture.detectChanges();
      expect(hostNames()).toEqual(["Bank", "Cloud"]);
    });

    it("combines with the other chips rather than replacing them", async () => {
      renderHost();
      await select(["pending"]);
      expect(hostNames()).toEqual(["Bank", "Cloud"]);

      hostFixture.componentInstance.ciphers.set([
        cipherView({ id: "a", name: "Amazon" }),
        cipherView({ id: "b", name: "Bank", favorite: true }),
        cipherView({ id: "c", name: "Cloud" }),
      ]);
      hostControl("favorites")!.setValue(true);
      await settle();
      matches.next(MATCHES());
      hostFixture.detectChanges();

      expect(hostNames()).toEqual(["Bank"]);
    });

    it("keeps every row for an option the provider does not offer", async () => {
      renderHost();

      await select(["retired"]);

      expect(hostNames()).toEqual(["Amazon", "Bank", "Cloud"]);
    });

    it("still narrows a lone option ID", async () => {
      renderHost();

      await select("privileged");

      expect(hostNames()).toEqual(["Amazon"]);
    });

    it("lets every row pass until the matches resolve", async () => {
      renderHost();

      hostControl("state")!.setValue(["privileged"]);
      await settle();

      expect(matches$).toHaveBeenCalledTimes(1);
      expect(hostNames()).toEqual(["Amazon", "Bank", "Cloud"]);
    });

    it("lets every row pass when matches$ fails", async () => {
      matches$.mockReturnValue(throwError(() => new Error("boom")));
      renderHost();

      hostControl("state")!.setValue(["privileged"]);
      await settle();

      expect(hostNames()).toEqual(["Amazon", "Bank", "Cloud"]);
    });

    it("filters again on each emission, keeping the selection and the other rows' DOM", async () => {
      renderHost();
      await select(["pending"]);
      expect(hostNames()).toEqual(["Bank", "Cloud"]);
      const rowsBefore = Array.from(hostFixture.nativeElement.querySelectorAll("bit-row"));
      const cloudRow = rowsBefore.find((row) =>
        (row as HTMLElement).textContent?.includes("Cloud"),
      );
      expect(cloudRow).toBeDefined();
      const bank = hostTable()
        .filtered()
        .find((cipher) => cipher.id === "b")!;
      hostTable().selectionModel().select(bank);
      hostFixture.detectChanges();

      matches.next(
        new Map([
          ["privileged", new Set(["a" as CipherId])],
          ["pending", new Set(["c" as CipherId])],
        ]),
      );
      hostFixture.detectChanges();

      expect(hostNames()).toEqual(["Cloud"]);
      expect(
        hostTable()
          .selectionModel()
          .selected()
          .map((cipher) => cipher.id),
      ).toEqual(["b"]);
      const rowsAfter = Array.from(hostFixture.nativeElement.querySelectorAll("bit-row"));
      expect(rowsAfter).toContain(cloudRow);
      expect(matches$).toHaveBeenCalledTimes(1);
    });

    it("counts every option off one matches$ call", async () => {
      renderHost();
      const chip = hostFixture.debugElement
        .queryAll(By.directive(FilterMenuComponent))
        .find((menu) => menu.componentInstance.key() === "state")!;

      chip.query(By.directive(MenuTriggerForDirective)).nativeElement.click();
      await settle();
      matches.next(MATCHES());
      hostFixture.detectChanges();

      expect(matches$).toHaveBeenCalledTimes(1);
      expect(hostTable().optionCount("state", ["privileged"])).toBe(1);
      expect(hostTable().optionCount("state", ["pending"])).toBe(2);
    });

    it("resets when Clear all is clicked", async () => {
      renderHost();
      await select(["privileged"]);
      expect(hostNames()).toEqual(["Amazon"]);

      (hostFixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>("#bit-table-toolbar_button_clear-all")!
        .click();
      hostFixture.detectChanges();

      expect(hostControl("state")!.value()).toEqual([]);
      expect(hostNames()).toEqual(["Amazon", "Bank", "Cloud"]);
    });
  });
});
