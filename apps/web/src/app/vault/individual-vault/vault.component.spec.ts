// jest.mock is hoisted before imports, allowing openCollectionDialog to be intercepted.
jest.mock("../../admin-console/organizations/shared/components/collection-dialog", () => ({
  ...jest.requireActual("../../admin-console/organizations/shared/components/collection-dialog"),
  openCollectionDialog: jest.fn(),
}));

import { NO_ERRORS_SCHEMA, signal, WritableSignal } from "@angular/core";
import { ComponentFixture, fakeAsync, TestBed, tick } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, convertToParamMap, Data, ParamMap, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Observable, of, Subject } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import {
  CollectionDetailsResponse,
  CollectionView,
} from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CipherId, CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherRepromptType, CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { DialogRef, DialogService, PopoverModule, ToastService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import {
  AddEditFolderDialogComponent,
  AddItemDialogComponent,
  AddItemDialogResult,
  BULK_DELETE_DIALOG,
  BulkDeleteDialogRef,
  BulkDeleteDialogResult,
  CipherRowMenuHandlers,
  CipherRowMenuService,
  COLLECTION_DIALOG,
  CollectionDialogOutcome,
  CollectionDialogRef,
  CollectionDialogTab,
  CollectionOptionsMenuComponent,
  DecryptionFailureDialogComponent,
  ARCHIVE_ROUTE,
  MY_ITEMS_ROUTE,
  MY_ITEMS_ROUTE_DATA,
  MY_VAULT_ROUTE,
  sharedFoldersCommands,
  TRASH_ROUTE,
  VaultCopyButtonsService,
  VaultNavItemType,
  VaultNavItemViewModel,
  VaultBatchBarService,
  VaultNavService,
  VaultRemountOnDirective,
  VaultsNavViewModel,
  CoachmarkComponent,
  CoachmarkService,
  PinnedSharedFoldersService,
} from "@bitwarden/vault";

import {
  CollectionDialogAction,
  CollectionDialogResult,
  openCollectionDialog,
} from "../../admin-console/organizations/shared/components/collection-dialog";
import { OrganizationWarningsService } from "../../billing/organizations/warnings/services";
import { ImportDialogComponent } from "../../tools/import/import-dialog.component";
import { WebVaultItemActionsService } from "../services/vault-item-actions.service";
import { WebVaultPromptService } from "../services/web-vault-prompt.service";

import { VaultComponent } from "./vault.component";

describe("VaultComponent", () => {
  const userId = "user-1" as UserId;
  const organizationId = "1b2c3d4e-5f60-4a1b-8c2d-3e4f5a6b7c8d" as OrganizationId;
  const otherOrganizationId = "9a8b7c6d-5e4f-4a3b-8c2d-1e2f3a4b5c6d" as OrganizationId;

  // The `:collectionId` segment only names a guid, so the shared folders the drill-in tests use
  // need real ones rather than readable stand-ins.
  const designId = "aaaa2222-bbbb-4ccc-8ddd-eeee11112222" as CollectionId;
  const engineeringId = "aaaa3333-bbbb-4ccc-8ddd-eeee11112222" as CollectionId;
  const platformId = "aaaa4444-bbbb-4ccc-8ddd-eeee11112222" as CollectionId;

  let fixture: ComponentFixture<VaultComponent>;
  let itemActions: MockProxy<WebVaultItemActionsService>;
  let cipherArchiveService: MockProxy<CipherArchiveService>;
  let batchBarService: {
    setConfig: jest.Mock;
    clearSelection: jest.Mock;
    completed$: Observable<void>;
    barVisible: () => boolean;
  };
  let configService: MockProxy<ConfigService>;
  let cipherRowMenuService: MockProxy<CipherRowMenuService>;
  let router: MockProxy<Router>;
  let restrictedItemTypesService: MockProxy<RestrictedItemTypesService>;
  let webVaultPromptService: MockProxy<WebVaultPromptService>;
  let organizationWarningsService: MockProxy<OrganizationWarningsService>;
  let coachmarkService: MockProxy<CoachmarkService>;
  let collectionService: MockProxy<CollectionService>;
  let collectionDialog: MockProxy<CollectionDialogRef>;
  let bulkDeleteDialog: MockProxy<BulkDeleteDialogRef>;
  let addItemDialogOpen: jest.SpyInstance;
  let addEditFolderDialogOpen: jest.SpyInstance;

  let ciphers$: Subject<CipherView[] | null>;
  let failedCiphers$: BehaviorSubject<CipherView[]>;
  let dialogService: MockProxy<DialogService>;
  let decryptionFailureDialogOpen: jest.SpyInstance;
  let folders$: BehaviorSubject<FolderView[]>;
  let collections$: BehaviorSubject<CollectionView[]>;
  let organizations$: BehaviorSubject<Organization[]>;
  let showQuickCopyActions$: BehaviorSubject<boolean>;
  let showSubscriptionEndedMessaging$: Subject<boolean>;
  let paramMap$: BehaviorSubject<ParamMap>;
  let queryParamMap$: BehaviorSubject<ParamMap>;
  let itemDialogOpen: WritableSignal<boolean>;
  let routeData$: BehaviorSubject<Data>;
  let vaultNav$: BehaviorSubject<VaultsNavViewModel>;

  const cipherId = "cccc1111-dddd-4eee-8fff-000011112222" as CipherId;

  const buildCipher = (overrides: Partial<CipherView> = {}) => {
    const cipher = new CipherView();
    cipher.id = cipherId;
    cipher.name = "Item";
    cipher.type = CipherType.Login;
    cipher.edit = true;
    cipher.favorite = false;
    cipher.reprompt = CipherRepromptType.None;
    return Object.assign(cipher, overrides);
  };

  const buildCipherFixture = (id: string, cipherOrganizationId?: OrganizationId) => {
    const cipher = buildCipher({ id });
    cipher.organizationId = cipherOrganizationId ?? null;
    return cipher;
  };

  const buildCollection = (id: string, collectionOrganizationId: OrganizationId) =>
    new CollectionView({
      id: id as CollectionId,
      organizationId: collectionOrganizationId,
      name: id,
    });

  const buildOrganization = (
    id: OrganizationId,
    name: string,
    overrides: Partial<Organization> = {},
  ) =>
    ({
      id,
      name,
      canCreateNewCollections: false,
      isProviderUser: false,
      ...overrides,
    }) as Organization;

  const personalNavItem: VaultNavItemViewModel = {
    id: userId,
    label: "myVault",
    color: "purple",
    icon: "bwi-user",
    type: VaultNavItemType.Personal,
    enabled: true,
  };

  const buildOrgNavItem = (id: OrganizationId, label: string): VaultNavItemViewModel => ({
    id,
    label,
    icon: "bwi-business",
    type: VaultNavItemType.Organization,
    enabled: true,
  });

  /**
   * Navigates the page to a vault scope, as its route would — with the collection segment wherever
   * that route carries it: "My items" declares it in its data, a shared folder drill-in takes it as
   * a param. See `scopedCollectionSegment`.
   */
  const scopeTo = (vaultId?: string, collectionId?: string) => {
    const inData = collectionId === MY_ITEMS_ROUTE;

    paramMap$.next(
      convertToParamMap({
        ...(vaultId == null ? {} : { vaultId }),
        ...(collectionId == null || inData ? {} : { collectionId }),
      }),
    );
    routeData$.next(inData ? MY_ITEMS_ROUTE_DATA : {});
    fixture.detectChanges();
  };

  const buildFolder = (id: string, name: string) => {
    const folder = new FolderView();
    folder.id = id;
    folder.name = name;
    return folder;
  };

  const component = () => fixture.componentInstance as any;

  /** The row menu handlers the component hands `CipherRowMenuService`. */
  const handlers = (): CipherRowMenuHandlers<CipherView> => {
    component().rowActions();
    return cipherRowMenuService.getRowActions.mock.calls.at(-1)![1];
  };

  beforeEach(async () => {
    ciphers$ = new Subject<CipherView[] | null>();
    failedCiphers$ = new BehaviorSubject<CipherView[]>([]);
    folders$ = new BehaviorSubject<FolderView[]>([]);
    collections$ = new BehaviorSubject<CollectionView[]>([]);
    organizations$ = new BehaviorSubject<Organization[]>([]);
    showQuickCopyActions$ = new BehaviorSubject<boolean>(false);
    showSubscriptionEndedMessaging$ = new Subject<boolean>();
    paramMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({}));
    queryParamMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({}));
    routeData$ = new BehaviorSubject<Data>({});
    // The multi-vault shape, matching the organizations most of this suite sets up.
    vaultNav$ = new BehaviorSubject<VaultsNavViewModel>({
      vaults: [
        personalNavItem,
        buildOrgNavItem(organizationId, "Acme corporation"),
        buildOrgNavItem(otherOrganizationId, "Other organization"),
      ],
      organizationDataOwnership: false,
    });

    itemActions = mock<WebVaultItemActionsService>();
    itemDialogOpen = signal(false);
    // `itemDialogOpen` is a readonly signal on the service, so it can't be assigned onto the mock.
    Object.defineProperty(itemActions, "itemDialogOpen", { value: itemDialogOpen });
    batchBarService = {
      setConfig: jest.fn(),
      clearSelection: jest.fn(),
      completed$: new Subject<void>(),
      barVisible: () => false,
    };
    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(false));
    configService.getFeatureFlag.mockResolvedValue(false);

    cipherArchiveService = mock<CipherArchiveService>();
    cipherArchiveService.showSubscriptionEndedMessaging$.mockReturnValue(
      showSubscriptionEndedMessaging$,
    );

    cipherRowMenuService = mock<CipherRowMenuService>();
    cipherRowMenuService.getRowActions.mockReturnValue([]);

    router = mock<Router>();
    router.navigate.mockResolvedValue(true);

    restrictedItemTypesService = mock<RestrictedItemTypesService>();
    // `restricted$` is readonly on the service, so it can't be assigned onto the mock.
    Object.defineProperty(restrictedItemTypesService, "restricted$", { value: of([]) });
    restrictedItemTypesService.isCipherRestricted.mockReturnValue(false);

    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: userId } as Account);

    const cipherService = mock<CipherService>();
    cipherService.cipherListViewsIncludingRestricted$.mockReturnValue(ciphers$ as never);
    cipherService.failedToDecryptCiphers$.mockReturnValue(failedCiphers$);

    const folderService = mock<FolderService>();
    folderService.folderViews$.mockReturnValue(folders$);

    collectionService = mock<CollectionService>();
    collectionService.decryptedCollections$.mockReturnValue(collections$);

    collectionDialog = mock<CollectionDialogRef>();
    bulkDeleteDialog = mock<BulkDeleteDialogRef>();

    // Needed only by the projected toolbar button's i18n pipe.
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    // Used by `Utils.getSortFunction` to sort `addCollection`'s eligible organizations — the mock
    // otherwise deep-mocks this into a truthy object whose `compare` isn't callable.
    i18nService.collator = undefined;

    const organizationService = mock<OrganizationService>();
    organizationService.memberOrganizations$.mockReturnValue(organizations$);
    organizationService.organizations$.mockReturnValue(organizations$);

    organizationWarningsService = mock<OrganizationWarningsService>();
    organizationWarningsService.showInactiveSubscriptionDialog$.mockReturnValue(of(undefined));

    const policyService = mock<PolicyService>();
    policyService.policyAppliesToUser$.mockReturnValue(of(false));

    const copyButtonsService = mock<VaultCopyButtonsService>();
    // `showQuickCopyActions$` is readonly on the service, so it can't be assigned onto the mock.
    Object.defineProperty(copyButtonsService, "showQuickCopyActions$", {
      value: showQuickCopyActions$,
    });

    webVaultPromptService = mock<WebVaultPromptService>();
    webVaultPromptService.conditionallyPromptUser.mockResolvedValue(undefined);

    coachmarkService = mock<CoachmarkService>();
    Object.defineProperty(coachmarkService, "activeStepId", { value: signal(null) });

    dialogService = mock<DialogService>();

    // Same reason as the dialog spies below: a static method stays spied across tests.
    decryptionFailureDialogOpen = jest
      .spyOn(DecryptionFailureDialogComponent, "open")
      .mockClear()
      .mockReturnValue({ closed: of(undefined) } as unknown as DialogRef<
        unknown,
        DecryptionFailureDialogComponent
      >);

    // `jest.spyOn` returns the existing mock (rather than a fresh one) once a static method is
    // already spied, so its call history survives across tests unless cleared explicitly here.
    addItemDialogOpen = jest
      .spyOn(AddItemDialogComponent, "open")
      .mockClear()
      .mockReturnValue({ closed: of(undefined) } as unknown as DialogRef<never>);

    addEditFolderDialogOpen = jest
      .spyOn(AddEditFolderDialogComponent, "open")
      .mockClear()
      .mockReturnValue({ closed: of(undefined) } as unknown as DialogRef<never>);

    // Same reasoning as above: the `jest.mock` factory creates `openCollectionDialog`'s jest.fn()
    // once for the whole file, so it needs an explicit reset each test too.
    jest
      .mocked(openCollectionDialog)
      .mockReset()
      .mockReturnValue({ closed: of(undefined) } as unknown as DialogRef<CollectionDialogResult>);

    await TestBed.configureTestingModule({
      imports: [VaultComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: paramMap$, data: routeData$, queryParamMap: queryParamMap$ },
        },
        { provide: CipherArchiveService, useValue: cipherArchiveService },
        { provide: CipherRowMenuService, useValue: cipherRowMenuService },
        { provide: CoachmarkService, useValue: coachmarkService },
        { provide: CipherService, useValue: cipherService },
        { provide: CollectionService, useValue: collectionService },
        { provide: ConfigService, useValue: configService },
        { provide: DialogService, useValue: dialogService },
        { provide: FolderService, useValue: folderService },
        { provide: I18nService, useValue: i18nService },
        { provide: OrganizationService, useValue: organizationService },
        { provide: OrganizationWarningsService, useValue: organizationWarningsService },
        { provide: PolicyService, useValue: policyService },
        { provide: RestrictedItemTypesService, useValue: restrictedItemTypesService },
        { provide: Router, useValue: router },
        { provide: VaultCopyButtonsService, useValue: copyButtonsService },
        // `viewModel$` takes a userId and returns the stream, so the double is a function.
        { provide: VaultNavService, useValue: { viewModel$: () => vaultNav$ } },
      ],
    })
      .overrideComponent(VaultComponent, {
        set: {
          // The child components pull in their own dependency trees (the header needs a router, the
          // table needs search and copy services), so NO_ERRORS_SCHEMA stands in for them. It has to
          // be declared here rather than on the TestBed module — a standalone component resolves
          // schemas from its own metadata. The i18n pipe stays, since a schema does not cover an
          // unresolved pipe, and neither does it cover a structural directive — without
          // `VaultRemountOnDirective` the table's template would never be instantiated.
          // `CoachmarkComponent` stays for the same reason the pipes do: the toolbar reads
          // `#importCoachmark.popover()`, which a schema-stubbed element cannot answer.
          imports: [
            I18nPipe,
            VaultRemountOnDirective,
            CoachmarkComponent,
            CollectionOptionsMenuComponent,
            PopoverModule,
          ],
          schemas: [NO_ERRORS_SCHEMA],
          providers: [
            { provide: WebVaultItemActionsService, useValue: itemActions },
            { provide: WebVaultPromptService, useValue: webVaultPromptService },
            { provide: VaultBatchBarService, useValue: batchBarService },
            { provide: COLLECTION_DIALOG, useValue: collectionDialog },
            { provide: BULK_DELETE_DIALOG, useValue: bulkDeleteDialog },
            {
              provide: PinnedSharedFoldersService,
              useValue: mock<PinnedSharedFoldersService>({
                pinnedIds$: () => of([]),
                activePinnedIds: signal([]),
              }),
            },
            { provide: ToastService, useValue: mock<ToastService>() },
          ],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(VaultComponent);
    fixture.detectChanges();
  });

  describe("onboarding prompts", () => {
    it("starts them once the page loads", () => {
      expect(webVaultPromptService.conditionallyPromptUser).toHaveBeenCalledTimes(1);
    });
  });

  describe("inactive subscription dialog", () => {
    const organization = buildOrganization(organizationId, "Acme corporation");
    const otherOrganization = buildOrganization(otherOrganizationId, "Smith family");

    it("shows for the only organization the account belongs to", () => {
      organizations$.next([organization]);

      expect(organizationWarningsService.showInactiveSubscriptionDialog$).toHaveBeenCalledWith(
        organization,
      );
    });

    it("does not show for an account with no organizations", () => {
      expect(organizationWarningsService.showInactiveSubscriptionDialog$).not.toHaveBeenCalled();
    });

    it("does not show for an account with more than one organization", () => {
      organizations$.next([organization, otherOrganization]);

      expect(organizationWarningsService.showInactiveSubscriptionDialog$).not.toHaveBeenCalled();
    });

    it("does not show again when the same organization is emitted again", () => {
      organizations$.next([organization]);
      organizations$.next([buildOrganization(organizationId, "Acme corporation")]);

      expect(organizationWarningsService.showInactiveSubscriptionDialog$).toHaveBeenCalledTimes(1);
    });

    it("stays subscribed to the dialog until the page is destroyed", () => {
      const dialog$ = new Subject<void>();
      organizationWarningsService.showInactiveSubscriptionDialog$.mockReturnValue(dialog$);

      organizations$.next([organization]);

      expect(dialog$.observed).toBe(true);

      fixture.destroy();

      expect(dialog$.observed).toBe(false);
    });
  });

  describe("ciphers", () => {
    it("is loading until the ciphers stream emits", () => {
      expect(component().loading()).toBe(true);

      ciphers$.next([buildCipher()]);
      fixture.detectChanges();

      expect(component().loading()).toBe(false);
    });

    it("ignores the null emitted before the first decrypt", () => {
      ciphers$.next(null);
      fixture.detectChanges();

      expect(component().loading()).toBe(true);
      expect(component().ciphers()).toEqual([]);
    });

    it("excludes trashed, archived, and restricted items", () => {
      const visible = buildCipher({ id: "visible" });
      const trashed = buildCipher({ id: "trashed", deletedDate: new Date() });
      const archived = buildCipher({ id: "archived", archivedDate: new Date() });
      const restricted = buildCipher({ id: "restricted" });

      restrictedItemTypesService.isCipherRestricted.mockImplementation(
        (cipher) => cipher.id === "restricted",
      );

      ciphers$.next([visible, trashed, archived, restricted]);
      fixture.detectChanges();

      expect(
        component()
          .ciphers()
          .map((c: CipherView) => c.id),
      ).toEqual(["visible"]);
    });

    it("lists PAM-gated (partial) items alongside ungated ones", () => {
      const ungated = buildCipher({ id: "ungated" });
      const gated = buildCipher({ id: "gated", partial: true });

      ciphers$.next([ungated, gated]);
      fixture.detectChanges();

      expect(
        component()
          .ciphers()
          .map((c: CipherView) => c.id),
      ).toEqual(["ungated", "gated"]);
    });

    it("excludes restricted items from every scope, trash and archive included", () => {
      const restricted = buildCipher({ id: "restricted", deletedDate: new Date() });

      restrictedItemTypesService.isCipherRestricted.mockReturnValue(true);

      ciphers$.next([restricted]);
      paramMap$.next(convertToParamMap({ vaultId: TRASH_ROUTE }));
      fixture.detectChanges();

      expect(component().ciphers()).toEqual([]);
    });
  });

  describe("decryption failures", () => {
    const buildFailedCipher = (overrides: Partial<CipherView> = {}) =>
      buildCipher({ decryptionFailure: true, ...overrides });

    it("opens the dialog with every failed item id", () => {
      failedCiphers$.next([
        buildFailedCipher({ id: "failed-1" }),
        buildFailedCipher({ id: "failed-2" }),
      ]);

      expect(decryptionFailureDialogOpen).toHaveBeenCalledWith(dialogService, {
        cipherIds: ["failed-1", "failed-2"],
      });
    });

    it("does not open when every item decrypted", () => {
      ciphers$.next([buildCipher()]);
      fixture.detectChanges();

      expect(decryptionFailureDialogOpen).not.toHaveBeenCalled();
    });

    it("ignores a trashed failure on a page that does not show it", () => {
      failedCiphers$.next([buildFailedCipher({ id: "failed", deletedDate: new Date() })]);

      expect(decryptionFailureDialogOpen).not.toHaveBeenCalled();
    });

    it("ignores an active failure on the Trash page", () => {
      scopeTo(TRASH_ROUTE);
      failedCiphers$.next([buildFailedCipher({ id: "failed-active" })]);

      expect(decryptionFailureDialogOpen).not.toHaveBeenCalled();
    });

    it("names a trashed failure on the Trash page, where it is a row", () => {
      scopeTo(TRASH_ROUTE);
      failedCiphers$.next([buildFailedCipher({ id: "failed-trashed", deletedDate: new Date() })]);

      expect(decryptionFailureDialogOpen).toHaveBeenCalledWith(dialogService, {
        cipherIds: ["failed-trashed"],
      });
    });

    it("ignores an active failure on the Archive page", () => {
      scopeTo(ARCHIVE_ROUTE);
      failedCiphers$.next([buildFailedCipher({ id: "failed-active" })]);

      expect(decryptionFailureDialogOpen).not.toHaveBeenCalled();
    });

    it("names an archived failure on the Archive page, where it is a row", () => {
      scopeTo(ARCHIVE_ROUTE);
      failedCiphers$.next([buildFailedCipher({ id: "failed-archived", archivedDate: new Date() })]);

      expect(decryptionFailureDialogOpen).toHaveBeenCalledWith(dialogService, {
        cipherIds: ["failed-archived"],
      });
    });

    it("names only the failures the scoped vault shows", () => {
      scopeTo(MY_VAULT_ROUTE);
      failedCiphers$.next([
        buildFailedCipher({ id: "failed-personal" }),
        Object.assign(buildFailedCipher({ id: "failed-in-org" }), { organizationId }),
      ]);

      expect(decryptionFailureDialogOpen).toHaveBeenCalledWith(dialogService, {
        cipherIds: ["failed-personal"],
      });
    });

    it("opens only once per visit", () => {
      failedCiphers$.next([buildFailedCipher({ id: "failed" })]);
      failedCiphers$.next([buildFailedCipher({ id: "failed" })]);

      expect(decryptionFailureDialogOpen).toHaveBeenCalledTimes(1);
    });

    it("lists a failed item among the rows", () => {
      failedCiphers$.next([buildFailedCipher({ id: "failed" })]);
      ciphers$.next([buildCipher({ id: "decrypted" })]);
      fixture.detectChanges();

      expect(
        component()
          .ciphers()
          .map((c: CipherView) => c.id),
      ).toEqual(["failed", "decrypted"]);
    });

    it("scopes a failed item by its organization", () => {
      failedCiphers$.next([
        buildFailedCipher({ id: "failed-personal" }),
        Object.assign(buildFailedCipher({ id: "failed-in-org" }), { organizationId }),
      ]);
      ciphers$.next([]);
      scopeTo(MY_VAULT_ROUTE);

      expect(
        component()
          .ciphers()
          .map((c: CipherView) => c.id),
      ).toEqual(["failed-personal"]);
    });

    it("keeps a failed item out of activeCiphers", () => {
      failedCiphers$.next([buildFailedCipher({ id: "failed" })]);
      ciphers$.next([]);
      fixture.detectChanges();

      expect(component().activeCiphers()).toEqual([]);
    });
  });

  describe("vault scope", () => {
    const personal = buildCipherFixture("personal");
    const inOrg = buildCipherFixture("in-org", organizationId);
    const inOtherOrg = buildCipherFixture("in-other-org", otherOrganizationId);
    const trashedPersonal = buildCipher({ id: "trashed-personal", deletedDate: new Date() });
    const trashedInOrg = Object.assign(buildCipherFixture("trashed-in-org", organizationId), {
      deletedDate: new Date(),
    });
    const archivedPersonal = buildCipher({ id: "archived-personal", archivedDate: new Date() });
    const archivedInOrg = Object.assign(buildCipherFixture("archived-in-org", organizationId), {
      archivedDate: new Date(),
    });

    const orgCollection = buildCollection("org-collection", organizationId);
    const otherOrgCollection = buildCollection("other-org-collection", otherOrganizationId);

    const organization = buildOrganization(organizationId, "Acme corporation");
    const otherOrganization = buildOrganization(otherOrganizationId, "Smith family");

    const rowIds = () =>
      component()
        .ciphers()
        .map((cipher: CipherView) => cipher.id);
    const collectionIds = () =>
      component()
        .scopedCollections()
        .map((collection: CollectionView) => collection.id);
    const organizationIds = () =>
      component()
        .scopedOrganizations()
        .map((organization: Organization) => organization.id);

    beforeEach(() => {
      ciphers$.next([
        personal,
        inOrg,
        inOtherOrg,
        trashedPersonal,
        trashedInOrg,
        archivedPersonal,
        archivedInOrg,
      ]);
      collections$.next([orgCollection, otherOrgCollection]);
      organizations$.next([organization, otherOrganization]);
      fixture.detectChanges();
    });

    describe("with no route segment", () => {
      it("shows every vault's active items, collections, and organizations", () => {
        expect(rowIds()).toEqual(["personal", "in-org", "in-other-org"]);
        expect(collectionIds()).toEqual(["org-collection", "other-org-collection"]);
        expect(organizationIds()).toEqual([organizationId, otherOrganizationId]);
      });

      it("leaves the search index unscoped and titles the header All items", () => {
        expect(component().scopedOrganizationId()).toBeUndefined();
        expect(component().title()).toBe("allItems");
      });

      it("offers Import and New item", () => {
        expect(component().showItemCreation()).toBe(true);
        expect(creationActions().every((el) => el != null)).toBe(true);
      });

      describe("for an account whose only vault is personal", () => {
        beforeEach(() => {
          vaultNav$.next({ vaults: [personalNavItem], organizationDataOwnership: false });
          fixture.detectChanges();
        });

        // The nav links such an account's one entry here, so the two are the same destination and
        // anything branching on the scope type has to see them as one.
        it("resolves to the personal vault scope", () => {
          expect(component().vaultScope()).toEqual({ type: "myVault" });
          expect(component().title()).toBe("myVault");
        });
      });

      // The account has one vault, but the nav gives it no unscoped entry to name.
      describe("for an account narrowed to one organization by data ownership", () => {
        beforeEach(() => {
          vaultNav$.next({
            vaults: [buildOrgNavItem(organizationId, "Acme corporation")],
            organizationDataOwnership: true,
          });
          fixture.detectChanges();
        });

        it("stays on All items, titling the header All items", () => {
          expect(component().vaultScope()).toEqual({ type: "allItems" });
          expect(component().title()).toBe("allItems");
        });
      });
    });

    describe("scoped to the personal vault", () => {
      beforeEach(() => scopeTo(MY_VAULT_ROUTE));

      it("shows only individually owned items", () => {
        expect(rowIds()).toEqual(["personal"]);
      });

      it("offers no shared folders or vaults, which the personal vault has none of", () => {
        expect(collectionIds()).toEqual([]);
        expect(organizationIds()).toEqual([]);
        expect(component().scopedOrganizationId()).toBeUndefined();
      });

      it("titles the header My vault", () => {
        expect(component().title()).toBe("myVault");
      });

      it("still offers Import and New item", () => {
        expect(component().showItemCreation()).toBe(true);
      });
    });

    /** The toolbar's Import button and New item menu, as rendered. */
    const creationActions = () => [
      fixture.nativeElement.querySelector("#vault-next_button_import"),
      fixture.nativeElement.querySelector("vault-new-cipher-menu"),
    ];

    describe("scoped to trash", () => {
      beforeEach(() => scopeTo(TRASH_ROUTE));

      it("shows trashed items from every vault", () => {
        expect(rowIds()).toEqual(["trashed-personal", "trashed-in-org"]);
      });

      it("keeps the shared folders and vaults of every vault, the way All items does", () => {
        expect(collectionIds()).toEqual(["org-collection", "other-org-collection"]);
        expect(organizationIds()).toEqual([organizationId, otherOrganizationId]);
        expect(component().scopedOrganizationId()).toBeUndefined();
      });

      it("titles the header Trash", () => {
        expect(component().title()).toBe("trash");
      });

      it("offers no way to add an item to it", () => {
        expect(component().showItemCreation()).toBe(false);
        expect(creationActions()).toEqual([null, null]);
      });
    });

    describe("scoped to the archive", () => {
      beforeEach(() => scopeTo(ARCHIVE_ROUTE));

      it("shows archived items from every vault", () => {
        expect(rowIds()).toEqual(["archived-personal", "archived-in-org"]);
      });

      it("keeps the shared folders and vaults of every vault, the way All items does", () => {
        expect(collectionIds()).toEqual(["org-collection", "other-org-collection"]);
        expect(organizationIds()).toEqual([organizationId, otherOrganizationId]);
      });

      it("titles the header Archive", () => {
        expect(component().title()).toBe("archiveNoun");
      });

      it("offers no way to add an item to it", () => {
        expect(component().showItemCreation()).toBe(false);
        expect(creationActions()).toEqual([null, null]);
      });
    });

    describe("scoped to a folder", () => {
      const folderId = "7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a";
      const inFolder = buildCipher({ id: "in-folder", folderId });
      const orgItemInFolder = Object.assign(buildCipherFixture("org-in-folder", organizationId), {
        folderId,
      });
      const inOtherFolder = buildCipher({ id: "in-other-folder", folderId: "other-folder" });
      const trashedInFolder = buildCipher({
        id: "trashed-in-folder",
        folderId,
        deletedDate: new Date(),
      });

      beforeEach(() => {
        ciphers$.next([personal, inFolder, orgItemInFolder, inOtherFolder, trashedInFolder]);
        folders$.next([Object.assign(new FolderView(), { id: folderId, name: "Family/Kids" })]);
        paramMap$.next(convertToParamMap({ folderId }));
        fixture.detectChanges();
      });

      it("resolves to the folder's scope, in no vault", () => {
        expect(component().vaultScope()).toEqual({ type: "folder", folderId });
      });

      it("shows only the folder's own active items, whichever vault owns them", () => {
        expect(rowIds()).toEqual(["in-folder", "org-in-folder"]);
      });

      it("keeps the shared folders and vaults of every vault, the way All items does", () => {
        expect(collectionIds()).toEqual(["org-collection", "other-org-collection"]);
        expect(organizationIds()).toEqual([organizationId, otherOrganizationId]);
      });

      it("titles the header with the folder's own name", () => {
        expect(component().title()).toBe("Kids");
      });

      it("names the folder for the empty state", () => {
        expect(component()["emptyFolderName"]()).toBe("Kids");
      });

      it("prefills new items into the folder", () => {
        expect(component()["scopedFolderId"]()).toBe(folderId);
      });

      it("nests new folders under the folder", () => {
        component().addFolder();

        expect(addEditFolderDialogOpen).toHaveBeenCalledWith(component()["dialogService"], {
          parentFolderId: folderId,
        });
      });
    });

    describe("subscription ended callout", () => {
      beforeEach(() => {
        ciphers$.next([]);
        fixture.detectChanges();
      });

      it("shows when scope is Archive and subscription has ended", () => {
        scopeTo(ARCHIVE_ROUTE);
        showSubscriptionEndedMessaging$.next(true);
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector("bit-callout")).not.toBeNull();
      });

      it("hides when scope is not Archive", () => {
        scopeTo(TRASH_ROUTE);
        showSubscriptionEndedMessaging$.next(true);
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector("bit-callout")).toBeNull();
      });

      it("hides when scope is Archive but subscription is active", () => {
        scopeTo(ARCHIVE_ROUTE);
        showSubscriptionEndedMessaging$.next(false);
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector("bit-callout")).toBeNull();
      });
    });

    describe("scoped to an organization vault", () => {
      beforeEach(() => scopeTo(organizationId));

      it("shows only that organization's items", () => {
        expect(rowIds()).toEqual(["in-org"]);
      });

      it("narrows the shared folders and vaults to that organization", () => {
        expect(collectionIds()).toEqual(["org-collection"]);
        expect(organizationIds()).toEqual([organizationId]);
      });

      it("scopes the table's search index to that organization", () => {
        expect(component().scopedOrganizationId()).toBe(organizationId);
      });

      it("titles the header All vault items", () => {
        expect(component().title()).toBe("allVaultItems");
      });

      it("shows a header tile rather than breadcrumbs", () => {
        expect(component().showBreadcrumbs()).toBe(false);
        expect(component().headerTile()).toBeDefined();
      });

      it("still counts the account's active My vault items for the Vault chip", () => {
        expect(component().myVaultItemCount()).toBe(1);
      });
    });

    describe("scoped to an organization's My items", () => {
      const myItemsId = "aaaa1111-bbbb-4ccc-8ddd-eeee11112222" as CollectionId;

      beforeEach(() => {
        vaultNav$.next({
          vaults: [
            personalNavItem,
            {
              ...buildOrgNavItem(organizationId, "Acme corporation"),
              defaultUserCollectionId: myItemsId,
            },
          ],
          organizationDataOwnership: true,
        });
        scopeTo(organizationId, MY_ITEMS_ROUTE);
      });

      it("titles the header My items", () => {
        expect(component().title()).toBe("myItemsV2");
      });

      it("shows a header tile rather than breadcrumbs", () => {
        expect(component().showBreadcrumbs()).toBe(false);
        expect(component().headerTile()).toBeDefined();
      });
    });

    describe("scoped to a shared folder", () => {
      beforeEach(() => {
        collections$.next([buildCollection(engineeringId, organizationId)]);
        scopeTo(organizationId, engineeringId);
      });

      it("shows breadcrumbs rather than a header tile", () => {
        expect(component().showBreadcrumbs()).toBe(true);
        expect(component().headerTile()).toBeUndefined();
      });

      describe("the collection options menu", () => {
        const manageableFolder = () =>
          Object.assign(buildCollection(engineeringId, organizationId), { manage: true });

        it("resolves the viewed folder and its organization for the menu", () => {
          collections$.next([manageableFolder()]);
          fixture.detectChanges();

          expect(component().currentCollection()?.id).toBe(engineeringId);
          expect(component().currentOrganization()?.id).toBe(organizationId);
        });

        describe("navigating away when the viewed folder disappears", () => {
          it("goes to the organization's shared folders list once the viewed folder disappears", () => {
            collections$.next([manageableFolder()]);
            fixture.detectChanges();

            collections$.next([]);
            fixture.detectChanges();

            expect(router.navigate).toHaveBeenCalledWith(sharedFoldersCommands(organizationId), {
              replaceUrl: true,
            });
          });

          it("stays put while the viewed folder is still there", () => {
            collections$.next([manageableFolder()]);
            fixture.detectChanges();

            expect(router.navigate).not.toHaveBeenCalled();
          });

          it("does nothing once the viewed folder disappears if the viewer has since moved to a different one", () => {
            collections$.next([manageableFolder()]);
            fixture.detectChanges();

            scopeTo(organizationId, designId);

            expect(router.navigate).not.toHaveBeenCalled();
          });

          it("navigates away when editing Access through the real child component leaves the viewer unassigned", fakeAsync(() => {
            collections$.next([manageableFolder()]);
            fixture.detectChanges();

            collectionDialog.open.mockImplementation(async () => {
              collections$.next([]);
              fixture.detectChanges();
              return CollectionDialogOutcome.Saved;
            });

            const menu = fixture.debugElement.query(By.directive(CollectionOptionsMenuComponent))
              .componentInstance as CollectionOptionsMenuComponent;
            void menu["editCollection"](CollectionDialogTab.Info);
            tick();

            expect(router.navigate).toHaveBeenCalledWith(sharedFoldersCommands(organizationId), {
              replaceUrl: true,
            });
          }));

          it("navigates away when deleting through the real child component's delete()", fakeAsync(() => {
            collections$.next([manageableFolder()]);
            fixture.detectChanges();

            bulkDeleteDialog.open.mockImplementation(async () => {
              collections$.next([]);
              fixture.detectChanges();
              return BulkDeleteDialogResult.Deleted;
            });

            const menu = fixture.debugElement.query(By.directive(CollectionOptionsMenuComponent))
              .componentInstance as CollectionOptionsMenuComponent;
            void menu["delete"]();
            tick();

            expect(router.navigate).toHaveBeenCalledWith(sharedFoldersCommands(organizationId), {
              replaceUrl: true,
            });
          }));
        });
      });
    });

    it("falls back to every active item when the segment names no destination", () => {
      scopeTo("acme-corp");

      expect(rowIds()).toEqual(["personal", "in-org", "in-other-org"]);
    });

    it("re-scopes when the route changes without leaving the page", () => {
      scopeTo(organizationId);
      expect(rowIds()).toEqual(["in-org"]);

      scopeTo(MY_VAULT_ROUTE);
      expect(rowIds()).toEqual(["personal"]);

      scopeTo(TRASH_ROUTE);
      expect(rowIds()).toEqual(["trashed-personal", "trashed-in-org"]);
    });

    it("keeps the banners and onboarding on the account's active items across every vault", () => {
      scopeTo(MY_VAULT_ROUTE);

      expect(
        component()
          .activeCiphers()
          .map((cipher: CipherView) => cipher.id),
      ).toEqual(["personal", "in-org", "in-other-org"]);
      expect(component().organizations()).toEqual([organization, otherOrganization]);
    });

    it("assigns to collections from every vault, not just the scoped one", async () => {
      scopeTo(MY_VAULT_ROUTE);

      await handlers().assignToCollections(personal);

      expect(itemActions.assignToCollections).toHaveBeenCalledWith(personal, [
        orgCollection,
        otherOrgCollection,
      ]);
    });
  });

  describe("filterScopeKey", () => {
    const sharedFolderId = "cccc3333-dddd-4eee-8fff-aaaa44445555";
    const myItemsId = "aaaa1111-bbbb-4ccc-8ddd-eeee11112222" as CollectionId;

    it("changes when the route moves to another vault", () => {
      scopeTo(MY_VAULT_ROUTE);
      const myVault = component().filterScopeKey();

      scopeTo(organizationId);

      expect(component().filterScopeKey()).not.toBe(myVault);
    });

    it("changes when the route drills into a shared folder", () => {
      scopeTo(organizationId);
      const organizationVault = component().filterScopeKey();

      scopeTo(organizationId, sharedFolderId);

      expect(component().filterScopeKey()).not.toBe(organizationVault);
    });

    it("holds steady when the nav resolves a my-items segment to its collection", () => {
      scopeTo(organizationId, MY_ITEMS_ROUTE);
      const key = component().filterScopeKey();

      vaultNav$.next({
        vaults: [
          personalNavItem,
          {
            ...buildOrgNavItem(organizationId, "Acme corporation"),
            defaultUserCollectionId: myItemsId,
          },
        ],
        organizationDataOwnership: true,
      });
      fixture.detectChanges();

      expect(component().filterScopeKey()).toBe(key);
    });

    it("holds steady across a route change that names the same scope", () => {
      scopeTo(organizationId);
      const key = component().filterScopeKey();

      paramMap$.next(convertToParamMap({ vaultId: organizationId, itemId: "an-item" }));
      fixture.detectChanges();

      expect(component().filterScopeKey()).toBe(key);
    });
  });

  describe("defaultCollectionId", () => {
    const myItemsId = "aaaa1111-bbbb-4ccc-8ddd-eeee11112222" as CollectionId;

    it("returns undefined when the scope is not an organization vault", () => {
      scopeTo(MY_VAULT_ROUTE);

      expect(component().defaultCollectionId()).toBeUndefined();
    });

    it("returns undefined when the org has no default user collection", () => {
      // The default nav entries built by buildOrgNavItem carry no defaultUserCollectionId.
      scopeTo(organizationId);

      expect(component().defaultCollectionId()).toBeUndefined();
    });

    it("returns the org's default user collection ID when the nav carries one", () => {
      vaultNav$.next({
        vaults: [
          personalNavItem,
          {
            ...buildOrgNavItem(organizationId, "Acme corporation"),
            defaultUserCollectionId: myItemsId,
          },
        ],
        organizationDataOwnership: true,
      });
      scopeTo(organizationId);

      expect(component().defaultCollectionId()).toBe(myItemsId);
    });
  });

  describe("filter option inputs", () => {
    it("drops the empty-id pseudo-folder that folderViews$ appends", () => {
      folders$.next([buildFolder("folder-1", "Work"), buildFolder("", "No folder")]);
      fixture.detectChanges();

      expect(
        component()
          .folders()
          .map((f: FolderView) => f.id),
      ).toEqual(["folder-1"]);
    });

    it("passes collections and organizations through to the table", () => {
      const collection = { id: "collection-1" } as CollectionView;
      const organization = { id: "org-1" } as Organization;

      collections$.next([collection]);
      organizations$.next([organization]);
      fixture.detectChanges();

      expect(component().collections()).toEqual([collection]);
      expect(component().organizations()).toEqual([organization]);
    });

    it("maps the user's quick-copy-actions preference to the table's copy presentation", () => {
      expect(component().copyPresentation()).toBe("collapsed");

      showQuickCopyActions$.next(true);
      fixture.detectChanges();

      expect(component().copyPresentation()).toBe("expanded");
    });
  });

  describe("scoped collections", () => {
    const collection = (id: CollectionId, name: string) =>
      new CollectionView({ id, organizationId, name });

    const engineering = collection(engineeringId, "Departments/Engineering");
    const platform = collection(platformId, "Departments/Engineering/Platform");
    const design = collection(designId, "Departments/Design");

    beforeEach(() => {
      collections$.next([design, engineering, platform]);
      fixture.detectChanges();
    });

    it("offers the collections of the vault the page is scoped to", () => {
      scopeTo(organizationId);

      expect(component().scopedCollections()).toEqual([design, engineering, platform]);
    });

    // An item belongs to as many shared folders as it was assigned to, so a row in the folder being
    // viewed may live in others too — the column has to be able to name them, and the chip to
    // offer them.
    it("keeps the whole vault on offer once the route drills into a folder", () => {
      scopeTo(organizationId, engineeringId);

      expect(component().scopedCollections()).toEqual([design, engineering, platform]);
    });
  });

  describe("rows for a shared folder", () => {
    it("keeps only the drilled-into folder's items", () => {
      const inFolder = buildCipher({ id: "in-folder", collectionIds: [engineeringId] });
      const inChildFolder = buildCipher({ id: "in-child", collectionIds: [platformId] });
      const elsewhere = buildCipher({ id: "elsewhere", collectionIds: [designId] });
      for (const cipher of [inFolder, inChildFolder, elsewhere]) {
        cipher.organizationId = organizationId;
      }

      ciphers$.next([inFolder, inChildFolder, elsewhere]);
      scopeTo(organizationId, engineeringId);

      expect(component().ciphers()).toEqual([inFolder]);
    });
  });

  describe("row actions", () => {
    it("builds the menu from the shared service, scoped to the user's collections", () => {
      const collection = { id: "collection-1" } as CollectionView;
      const menu = [{ id: "edit" }] as any[];
      cipherRowMenuService.getRowActions.mockReturnValue(menu);

      collections$.next([collection]);
      fixture.detectChanges();

      expect(component().rowActions()).toBe(menu);
      expect(cipherRowMenuService.getRowActions).toHaveBeenLastCalledWith(
        [collection],
        expect.anything(),
      );
    });

    it("routes edit and clone to the web dialogs", async () => {
      const item = buildCipher();

      await handlers().edit(item);
      await handlers().clone(item);

      expect(itemActions.edit).toHaveBeenCalledWith(item);
      expect(itemActions.clone).toHaveBeenCalledWith(item);
    });

    it("passes the user's collections to the assign handler", async () => {
      const item = buildCipher();
      const collection = { id: "collection-1" } as CollectionView;
      collections$.next([collection]);
      fixture.detectChanges();

      await handlers().assignToCollections(item);

      expect(itemActions.assignToCollections).toHaveBeenCalledWith(item, [collection]);
    });
  });

  describe("item activation", () => {
    it("opens the read-only view when an item's name is activated", async () => {
      const item = buildCipher();

      await component().itemAction(item);

      expect(itemActions.view).toHaveBeenCalledWith(item);
      expect(itemActions.edit).not.toHaveBeenCalled();
    });
  });

  describe("toolbar", () => {
    it("adds a cipher of the type chosen from vault-new-cipher-menu's legacy dropdown", async () => {
      await component().addCipher(CipherType.Card);

      expect(itemActions.add).toHaveBeenCalledWith(CipherType.Card, {
        organizationId: undefined,
        collectionId: undefined,
      });
    });

    it("opens the add-item form for the type chosen from the picker dialog", async () => {
      addItemDialogOpen.mockReturnValue({
        closed: of({ result: AddItemDialogResult.Cipher, cipherType: CipherType.Card }),
      } as unknown as DialogRef<never>);

      await component().openAddItemDialog("toolbar");

      expect(itemActions.add).toHaveBeenCalledWith(CipherType.Card, {
        organizationId: undefined,
        collectionId: undefined,
      });
    });

    it("does nothing if the picker dialog is dismissed without a selection", async () => {
      await component().openAddItemDialog("toolbar");

      expect(itemActions.add).not.toHaveBeenCalled();
    });

    it("prefills the organization and shared folder in scope when adding a cipher", async () => {
      scopeTo(organizationId, engineeringId);

      await component().addCipher(CipherType.Card);

      expect(itemActions.add).toHaveBeenCalledWith(CipherType.Card, {
        organizationId,
        collectionId: engineeringId,
      });
    });

    it("prefills the organization and shared folder in scope when opening the add-item form", async () => {
      scopeTo(organizationId, engineeringId);
      addItemDialogOpen.mockReturnValue({
        closed: of({ result: AddItemDialogResult.Cipher, cipherType: CipherType.Card }),
      } as unknown as DialogRef<never>);

      await component().openAddItemDialog("toolbar");

      expect(itemActions.add).toHaveBeenCalledWith(CipherType.Card, {
        organizationId,
        collectionId: engineeringId,
      });
    });

    it("prefills nothing for the my-items sentinel when the organization has no such collection", async () => {
      // None of this suite's nav entries carry a `defaultUserCollectionId`, so `resolveVaultScope`
      // cannot resolve the sentinel and the scope falls back to every active item.
      scopeTo(organizationId, "my-items");

      await component().addCipher(CipherType.Card);

      expect(itemActions.add).toHaveBeenCalledWith(CipherType.Card, {
        organizationId: undefined,
        collectionId: undefined,
      });
    });

    it("only offers cipher creation when the picker opens from the empty state", async () => {
      await component().openAddItemDialog("empty");

      expect(addItemDialogOpen.mock.calls.at(-1)![1]).toEqual({
        canCreateCipher: true,
        canCreateSshKey: true,
        canCreateFolder: false,
        canCreateCollection: false,
      });
    });

    it("also offers folder and shared folder creation when the picker opens from the toolbar", async () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      fixture.detectChanges();

      await component().openAddItemDialog("toolbar");

      expect(addItemDialogOpen.mock.calls.at(-1)![1]).toEqual({
        canCreateCipher: true,
        canCreateSshKey: true,
        canCreateFolder: true,
        canCreateCollection: true,
      });
    });

    it("opens the add/edit folder dialog when Folder is picked from the picker dialog", async () => {
      addItemDialogOpen.mockReturnValue({
        closed: of({ result: AddItemDialogResult.Folder }),
      } as unknown as DialogRef<never>);

      await component().openAddItemDialog("toolbar");

      expect(addEditFolderDialogOpen).toHaveBeenCalled();
    });

    it("opens the collection dialog when Shared folder is picked from the picker dialog", async () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      addItemDialogOpen.mockReturnValue({
        closed: of({ result: AddItemDialogResult.Collection }),
      } as unknown as DialogRef<never>);

      await component().openAddItemDialog("toolbar");

      expect(openCollectionDialog).toHaveBeenCalled();
    });
  });

  describe("canCreateCollections", () => {
    it("is false when there are no organizations", () => {
      expect(component().canCreateCollections()).toBeFalsy();
    });

    it("is false when no organization allows creating collections", () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: false }),
      ]);
      fixture.detectChanges();

      expect(component().canCreateCollections()).toBe(false);
    });

    it("is true when an organization allows creating collections", () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      fixture.detectChanges();

      expect(component().canCreateCollections()).toBe(true);
    });

    it("is false when the only organization allowing collection creation is a provider user", () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", {
          canCreateNewCollections: true,
          isProviderUser: true,
        }),
      ]);
      fixture.detectChanges();

      expect(component().canCreateCollections()).toBe(false);
    });

    it("is true for an organization vault scoped to an eligible organization", () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      scopeTo(organizationId);

      expect(component().canCreateCollections()).toBe(true);
    });

    it("is false for the personal vault even when an organization is eligible", () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      scopeTo(MY_VAULT_ROUTE);

      expect(component().canCreateCollections()).toBe(false);
    });

    it("is false for trash even when an organization is eligible", () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      scopeTo(TRASH_ROUTE);

      expect(component().canCreateCollections()).toBe(false);
    });

    it("is false for the archive even when an organization is eligible", () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      scopeTo(ARCHIVE_ROUTE);

      expect(component().canCreateCollections()).toBe(false);
    });
  });

  describe("addFolder", () => {
    it("opens the add/edit folder dialog with no parent outside a folder", () => {
      component().addFolder();

      expect(addEditFolderDialogOpen).toHaveBeenCalledWith(component()["dialogService"], {
        parentFolderId: undefined,
      });
    });
  });

  describe("addCollection", () => {
    it("does nothing when no organization allows creating collections", async () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: false }),
      ]);
      fixture.detectChanges();

      await component().addCollection();

      expect(openCollectionDialog).not.toHaveBeenCalled();
    });

    it("defaults the organization to the scoped organization when it can create collections", async () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
        buildOrganization(otherOrganizationId, "Smith family", { canCreateNewCollections: true }),
      ]);
      scopeTo(otherOrganizationId);

      await component().addCollection();

      expect(jest.mocked(openCollectionDialog).mock.calls.at(-1)![1].data).toMatchObject({
        organizationId: otherOrganizationId,
      });
    });

    it("falls back to the first eligible organization when the scoped organization can't create collections", async () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
        buildOrganization(otherOrganizationId, "Smith family", { canCreateNewCollections: false }),
      ]);
      scopeTo(otherOrganizationId);

      await component().addCollection();

      expect(jest.mocked(openCollectionDialog).mock.calls.at(-1)![1].data).toMatchObject({
        organizationId,
      });
    });

    it("passes the scoped shared folder as the parent collection", async () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      scopeTo(organizationId, engineeringId);

      await component().addCollection();

      expect(jest.mocked(openCollectionDialog).mock.calls.at(-1)![1].data).toMatchObject({
        parentCollectionId: engineeringId,
      });
    });

    it("upserts the saved collection into CollectionService", async () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      fixture.detectChanges();
      const savedCollection = {
        id: "new-collection-id",
        organizationId,
        name: "Engineering",
      } as CollectionDetailsResponse;
      jest.mocked(openCollectionDialog).mockReturnValue({
        closed: of({ action: CollectionDialogAction.Saved, collection: savedCollection }),
      } as unknown as DialogRef<CollectionDialogResult>);

      await component().addCollection();

      expect(collectionService.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ id: "new-collection-id", organizationId, name: "Engineering" }),
        userId,
      );
    });

    it("does not upsert when the dialog is dismissed without saving", async () => {
      organizations$.next([
        buildOrganization(organizationId, "Acme corporation", { canCreateNewCollections: true }),
      ]);
      fixture.detectChanges();

      await component().addCollection();

      expect(collectionService.upsert).not.toHaveBeenCalled();
    });
  });

  describe("bulk actions", () => {
    it("feeds the batch bar the vault context", () => {
      fixture.detectChanges();

      expect(batchBarService.setConfig).toHaveBeenCalledWith(
        expect.objectContaining({ isOrgVault: false }),
      );
    });

    it("reports whether the page has ciphers, which gates assign-to-collections", () => {
      fixture.detectChanges();

      const [config] = batchBarService.setConfig.mock.calls.at(-1)!;
      expect(config.hasCiphers).toBe(component().ciphers().length > 0);
    });

    it("tells the batch bar when the page is scoped to the trash", () => {
      scopeTo(TRASH_ROUTE);

      const [config] = batchBarService.setConfig.mock.calls.at(-1)!;
      expect(config.inTrash).toBe(true);
    });

    it("reports not-trash for every other scope", () => {
      scopeTo(MY_VAULT_ROUTE);

      const [config] = batchBarService.setConfig.mock.calls.at(-1)!;
      expect(config.inTrash).toBe(false);
    });

    it("tells the batch bar which shared folder the page has drilled into", () => {
      collections$.next([buildCollection(engineeringId, organizationId)]);
      scopeTo(organizationId, engineeringId);

      const [config] = batchBarService.setConfig.mock.calls.at(-1)!;
      expect(config.activeCollectionId).toBe(engineeringId);
    });

    it("names no shared folder when the page is scoped to a whole vault", () => {
      collections$.next([buildCollection(engineeringId, organizationId)]);
      scopeTo(organizationId);

      const [config] = batchBarService.setConfig.mock.calls.at(-1)!;
      expect(config.activeCollectionId).toBeUndefined();
    });

    it("names no shared folder while the sentinel is still unresolved", () => {
      collections$.next([buildCollection(engineeringId, organizationId)]);
      // The nav hasn't loaded, so `resolveVaultScope` leaves the sentinel in place.
      vaultNav$.next(undefined as unknown as VaultsNavViewModel);
      scopeTo(organizationId, MY_ITEMS_ROUTE);

      expect(component().vaultScope()).toEqual({
        type: "organization",
        organizationId,
        collectionId: MY_ITEMS_ROUTE,
      });

      const [config] = batchBarService.setConfig.mock.calls.at(-1)!;
      expect(config.activeCollectionId).toBeUndefined();
    });

    it("clears the selection when the side nav scopes the page elsewhere", () => {
      scopeTo(MY_VAULT_ROUTE);
      batchBarService.clearSelection.mockClear();

      scopeTo(TRASH_ROUTE);

      expect(batchBarService.clearSelection).toHaveBeenCalled();
    });

    it("does not clear on the page's initial render", () => {
      expect(batchBarService.clearSelection).not.toHaveBeenCalled();
    });

    it("does not clear when the same scope re-emits", () => {
      scopeTo(TRASH_ROUTE);
      batchBarService.clearSelection.mockClear();

      scopeTo(TRASH_ROUTE);

      expect(batchBarService.clearSelection).not.toHaveBeenCalled();
    });

    it("passes the unscoped collections", () => {
      fixture.detectChanges();

      const [config] = batchBarService.setConfig.mock.calls.at(-1)!;
      expect(config.allCollections).toEqual(component().collections());
    });
  });

  describe("openImport", () => {
    let legacyOpen: jest.SpyInstance;

    beforeEach(() => {
      legacyOpen = jest
        .spyOn(ImportDialogComponent, "open")
        .mockClear()
        .mockReturnValue({} as DialogRef);
    });

    it("opens the legacy import dialog when the flag is off", async () => {
      configService.getFeatureFlag.mockResolvedValue(false);

      await component().openImport();

      expect(legacyOpen).toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("navigates to the new import source picker page when the flag is on", async () => {
      configService.getFeatureFlag.mockResolvedValue(true);

      await component().openImport();

      expect(router.navigate).toHaveBeenCalledWith(["/tools/import"]);
      expect(legacyOpen).not.toHaveBeenCalled();
    });

    it("starts the new import on the organization when viewing an org vault", async () => {
      configService.getFeatureFlag.mockResolvedValue(true);
      scopeTo(organizationId);

      await component().openImport();

      expect(router.navigate).toHaveBeenCalledWith(["/tools/import"], {
        queryParams: { defaultOrganizationId: organizationId },
      });
    });

    it("starts the new import on the shared folder too when viewing one", async () => {
      const sharedFolderId = "6f1e2d3c-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
      configService.getFeatureFlag.mockResolvedValue(true);
      scopeTo(organizationId, sharedFolderId);

      await component().openImport();

      expect(router.navigate).toHaveBeenCalledWith(["/tools/import"], {
        queryParams: {
          defaultOrganizationId: organizationId,
          defaultCollectionId: sharedFolderId,
        },
      });
    });

    it("starts the new import from My vault so it ends there", async () => {
      configService.getFeatureFlag.mockResolvedValue(true);
      scopeTo(MY_VAULT_ROUTE);

      await component().openImport();

      expect(router.navigate).toHaveBeenCalledWith(["/tools/import"], {
        queryParams: { startedFrom: "my-vault" },
      });
    });

    it("starts the new import from Trash so it ends there", async () => {
      configService.getFeatureFlag.mockResolvedValue(true);
      scopeTo(TRASH_ROUTE);

      await component().openImport();

      expect(router.navigate).toHaveBeenCalledWith(["/tools/import"], {
        queryParams: { startedFrom: "trash" },
      });
    });

    it("starts the new import from an organization's My items so it ends there", async () => {
      const myItemsId = "aaaa1111-bbbb-4ccc-8ddd-eeee11112222" as CollectionId;
      configService.getFeatureFlag.mockResolvedValue(true);
      vaultNav$.next({
        vaults: [
          personalNavItem,
          { ...buildOrgNavItem(organizationId, "Acme"), defaultUserCollectionId: myItemsId },
        ],
        organizationDataOwnership: true,
      });
      scopeTo(organizationId, MY_ITEMS_ROUTE);

      await component().openImport();

      expect(router.navigate).toHaveBeenCalledWith(["/tools/import"], {
        queryParams: {
          defaultOrganizationId: organizationId,
          defaultCollectionId: myItemsId,
          startedFrom: "my-items",
        },
      });
    });

    it("passes the scoped organization ID to the legacy dialog when viewing an org vault", async () => {
      configService.getFeatureFlag.mockResolvedValue(false);
      scopeTo(organizationId);

      await component().openImport();

      expect(legacyOpen).toHaveBeenCalledTimes(1);
      expect(legacyOpen.mock.calls[0][1]).toBe(organizationId);
    });

    it("passes undefined to the legacy dialog when viewing the personal vault", async () => {
      configService.getFeatureFlag.mockResolvedValue(false);
      scopeTo(MY_VAULT_ROUTE);

      await component().openImport();

      expect(legacyOpen).toHaveBeenCalledTimes(1);
      expect(legacyOpen.mock.calls[0][1]).toBeUndefined();
    });
  });

  describe("item deep links", () => {
    /** Clears the `loading` gate the deep-link dispatch waits on. */
    const loadItems = () => {
      ciphers$.next([buildCipher()]);
      fixture.detectChanges();
    };

    const linkTo = (params: Record<string, string>) => {
      queryParamMap$.next(convertToParamMap(params));
      fixture.detectChanges();
    };

    it("waits for the items to decrypt, which an item that exists needs to be found", () => {
      linkTo({ itemId: cipherId });

      expect(itemActions.viewById).not.toHaveBeenCalled();

      loadItems();

      expect(itemActions.viewById).toHaveBeenCalledWith(cipherId);
    });

    describe("once the items load", () => {
      beforeEach(() => {
        loadItems();
      });

      it("opens the item read-only when the URL names one with no action", () => {
        linkTo({ itemId: cipherId });

        expect(itemActions.viewById).toHaveBeenCalledWith(cipherId);
      });

      it("honors the param's original cipherId name", () => {
        linkTo({ cipherId: cipherId });

        expect(itemActions.viewById).toHaveBeenCalledWith(cipherId);
      });

      it("opens the edit form", () => {
        linkTo({ itemId: cipherId, action: "edit" });

        expect(itemActions.editById).toHaveBeenCalledWith(cipherId);
      });

      it("opens the clone form", () => {
        linkTo({ itemId: cipherId, action: "clone" });

        expect(itemActions.cloneById).toHaveBeenCalledWith(cipherId);
      });

      it("reports a decryption failure", () => {
        linkTo({ itemId: cipherId, action: "showFailedToDecrypt" });

        expect(itemActions.showDecryptionFailure).toHaveBeenCalledWith(cipherId);
      });

      it.each(["view", "edit", "clone"])(
        "reports a decryption failure for a %s link to an item that failed to decrypt",
        (action) => {
          failedCiphers$.next([buildCipher({ decryptionFailure: true })]);

          linkTo({ itemId: cipherId, action });

          expect(itemActions.showDecryptionFailure).toHaveBeenCalledWith(cipherId);
          expect(itemActions.viewById).not.toHaveBeenCalled();
          expect(itemActions.editById).not.toHaveBeenCalled();
          expect(itemActions.cloneById).not.toHaveBeenCalled();
        },
      );

      it("reads an action it does not recognize as a view", () => {
        linkTo({ itemId: cipherId, action: "somethingElse" });

        expect(itemActions.viewById).toHaveBeenCalledWith(cipherId);
      });

      it("opens nothing when the URL names no item", () => {
        linkTo({ action: "edit" });

        expect(itemActions.viewById).not.toHaveBeenCalled();
        expect(itemActions.editById).not.toHaveBeenCalled();
      });

      it("opens nothing when the item id is not a guid", () => {
        linkTo({ itemId: "not-a-guid" });

        expect(itemActions.viewById).not.toHaveBeenCalled();
      });

      it("dispatches a link once, so the params the dialog leaves behind do not reopen it", () => {
        linkTo({ itemId: cipherId });
        fixture.detectChanges();

        expect(itemActions.viewById).toHaveBeenCalledTimes(1);
      });

      it("ignores the params the dialog writes while it is open", () => {
        linkTo({ itemId: cipherId });
        itemDialogOpen.set(true);

        linkTo({ itemId: cipherId, action: "edit" });

        expect(itemActions.editById).not.toHaveBeenCalled();
      });

      it("opens the item again on a second link to it", () => {
        linkTo({ itemId: cipherId });
        linkTo({});
        linkTo({ itemId: cipherId });

        expect(itemActions.viewById).toHaveBeenCalledTimes(2);
      });
    });
  });
});
