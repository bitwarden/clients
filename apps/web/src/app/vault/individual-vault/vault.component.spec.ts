import { SelectionModel } from "@angular/cdk/collections";
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  NO_ERRORS_SCHEMA,
  signal,
} from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, convertToParamMap, Params, provideRouter, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, EMPTY, firstValueFrom, of, Subject } from "rxjs";
import { map } from "rxjs/operators";

import {
  CollectionAdminService,
  CollectionService,
  OrganizationUserApiService,
} from "@bitwarden/admin-console/common";
import { SearchPipe } from "@bitwarden/angular/pipes/search.pipe";
import { AuthRequestServiceAbstraction } from "@bitwarden/auth/common";
import { AutomaticUserConfirmationService } from "@bitwarden/auto-confirm";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { LogoutService } from "@bitwarden/common/auth/logout";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { EventCollectionService } from "@bitwarden/common/dirt/event-logs";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { BroadcasterService } from "@bitwarden/common/platform/abstractions/broadcaster.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { StateProvider } from "@bitwarden/common/platform/state";
import { SyncService } from "@bitwarden/common/platform/sync";
import { ProviderService } from "@bitwarden/common/provider";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { SearchService } from "@bitwarden/common/vault/abstractions/search.service";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { TreeNode } from "@bitwarden/common/vault/models/domain/tree-node";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { DialogRef, DialogService, ScrollLayoutService, ToastService } from "@bitwarden/components";
import { MessageListener } from "@bitwarden/messaging";
import { GlobalStateProvider } from "@bitwarden/state";
import { LockService } from "@bitwarden/unlock";
import {
  ASSIGN_COLLECTIONS_DIALOG,
  AssignCollectionsDialogRef,
  AssignCollectionsResult,
  ATTACHMENTS_NUDGE_OPTIONS,
  AttachmentsV2Component,
  BULK_DELETE_DIALOG,
  BulkDeleteDialogRef,
  BulkDeleteDialogResult,
  DefaultCipherFormConfigService,
  MY_REQUESTS_FILTER_ID,
  PasswordRepromptService,
  RoutedVaultFilterBridgeService,
  RoutedVaultFilterModel,
  RoutedVaultFilterService,
  VaultBatchBarService,
  VaultCopyButtonsService,
  VaultFilter,
  VaultFilterServiceAbstraction,
  VaultItem,
  VaultItemDialogComponent,
  VaultItemDialogResult,
  VaultItemEvent,
  VaultItemsTransferService,
  NewItemTypesAnnouncementService,
} from "@bitwarden/vault";

import { OrganizationWarningsService } from "../../billing/organizations/warnings/services";
import { ProductSwitcherService } from "../../layouts/product-switcher/shared/product-switcher.service";
import { VaultItemsComponent } from "../components/vault-items/vault-items.component";
import { WebVaultExtensionPromptService } from "../services/web-vault-extension-prompt.service";
import { WebVaultPromptService } from "../services/web-vault-prompt.service";
import { WelcomeDialogService } from "../services/welcome-dialog.service";

import { VaultBannersService } from "./vault-banners/services/vault-banners.service";
import {
  VaultGatedCollectionBanner,
  VAULT_GATED_COLLECTION_BANNER,
} from "./vault-gated-collection-banner.token";
import { VaultOnboardingService } from "./vault-onboarding/services/abstraction/vault-onboarding.service";
import { VaultComponent } from "./vault.component";

@Component({
  selector: "app-test-gated-collection-banner",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span data-testid="gated-collection-banner">{{
    collection()?.hasEnabledAccessRule
  }}</span>`,
})
class TestGatedCollectionBannerComponent implements VaultGatedCollectionBanner {
  readonly collection = input<{ hasEnabledAccessRule?: boolean } | null | undefined>(undefined);
}

const TEST_CIPHER_ID = "test-cipher-id";
const TEST_USER_ID = "test-user-id" as UserId;

describe("VaultComponent", () => {
  let component: VaultComponent<any>;
  let fixture: ComponentFixture<VaultComponent<any>>;
  let queryParamsSubject: BehaviorSubject<Params>;
  let routedFilterSubject: BehaviorSubject<RoutedVaultFilterModel>;

  let mockCipher: Cipher;
  let openVaultItemDialogSpy: jest.SpyInstance;

  beforeEach(async () => {
    queryParamsSubject = new BehaviorSubject<Params>({});
    routedFilterSubject = new BehaviorSubject<RoutedVaultFilterModel>({});
    openVaultItemDialogSpy = jest.spyOn(VaultItemDialogComponent, "open").mockReturnValue({
      closed: new Subject<VaultItemDialogResult>(),
    } as unknown as DialogRef<VaultItemDialogResult, unknown>);

    openVaultItemDialogSpy.mockClear();

    mockCipher = {
      id: TEST_CIPHER_ID,
      reprompt: 0,
      type: CipherType.Login,
      edit: true,
    } as Cipher;

    const cipherServiceMock = mock<CipherService>();
    cipherServiceMock.get.mockResolvedValue(mockCipher);
    // The vault list reads the partials-inclusive stream; other consumers read `cipherListViews$`.
    cipherServiceMock.cipherListViewsIncludingRestricted$.mockReturnValue(of([]));
    cipherServiceMock.cipherListViews$.mockReturnValue(of([]));
    cipherServiceMock.failedToDecryptCiphers$.mockReturnValue(of([]));

    const organizationServiceMock = mock<OrganizationService>();
    organizationServiceMock.organizations$.mockReturnValue(of([]));

    const collectionServiceMock = mock<CollectionService>();
    collectionServiceMock.decryptedCollections$.mockReturnValue(of([]));

    const billingMock = mock<BillingAccountProfileStateService>();
    billingMock.hasPremiumFromAnySource$.mockReturnValue(of(false));

    const policyServiceMock = mock<PolicyService>();
    policyServiceMock.policyAppliesToUser$.mockReturnValue(of(false));
    policyServiceMock.policiesByType$.mockReturnValue(of([]));

    const mockActivatedRoute = {
      queryParams: queryParamsSubject.asObservable(),
      params: of({}),
      queryParamMap: queryParamsSubject.pipe(map((p) => convertToParamMap(p))),
      paramMap: of(convertToParamMap({})),
      data: of({}),
    };

    const emptyTreeNode = (name: string) => new TreeNode({ id: "", name } as any, null);

    await TestBed.configureTestingModule({
      imports: [VaultComponent],
      providers: [
        provideRouter([]),
        {
          provide: NewItemTypesAnnouncementService,
          useValue: { coachmarkCopy$: of(null), badges$: of({ userId: "user-id", types: [] }) },
        },
        // The coachmark tour opens the side nav for its nav-anchored steps, so CoachmarkService
        // resolves SideNavService, which reads its width from global state.
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
        {
          provide: VAULT_GATED_COLLECTION_BANNER,
          useValue: TestGatedCollectionBannerComponent,
        },
        { provide: MessagingService, useValue: mock<MessagingService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: BroadcasterService, useValue: mock<BroadcasterService>() },
        {
          provide: VaultFilterServiceAbstraction,
          useValue: {
            ...mock<VaultFilterServiceAbstraction>(),
            collectionTree$: of(emptyTreeNode("collections")),
            folderTree$: of(emptyTreeNode("folders")),
            organizationTree$: of(emptyTreeNode("organizations")),
            cipherTypeTree$: of(emptyTreeNode("cipherTypes")),
            filteredCollections$: of([]),
          },
        },
        { provide: PasswordRepromptService, useValue: mock<PasswordRepromptService>() },
        { provide: FolderService, useValue: mock<FolderService>() },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: TotpService, useValue: mock<TotpService>() },
        { provide: EventCollectionService, useValue: mock<EventCollectionService>() },
        { provide: SearchService, useValue: mock<SearchService>() },
        { provide: SearchPipe, useValue: mock<SearchPipe>() },
        { provide: ApiService, useValue: mock<ApiService>() },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: BillingApiServiceAbstraction, useValue: mock<BillingApiServiceAbstraction>() },
        { provide: OrganizationWarningsService, useValue: mock<OrganizationWarningsService>() },
        { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
        { provide: PremiumUpgradeNudgeService, useValue: mock<PremiumUpgradeNudgeService>() },
        { provide: SyncService, useValue: mock<SyncService>() },
        {
          provide: ConfigService,
          useValue: {
            ...mock<ConfigService>(),
            getFeatureFlag$: jest.fn().mockReturnValue(of(false)),
            getFeatureFlag: jest.fn().mockResolvedValue(false),
          },
        },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: WelcomeDialogService, useValue: mock<WelcomeDialogService>() },
        { provide: OrganizationUserApiService, useValue: mock<OrganizationUserApiService>() },
        { provide: CollectionAdminService, useValue: mock<CollectionAdminService>() },
        { provide: CipherAuthorizationService, useValue: mock<CipherAuthorizationService>() },
        { provide: ProviderService, useValue: mock<ProviderService>() },
        { provide: LogoutService, useValue: mock<LogoutService>() },
        { provide: LockService, useValue: mock<LockService>() },
        {
          provide: AvatarService,
          useValue: { ...mock<AvatarService>(), avatarColor$: of(null) },
        },
        {
          provide: StateProvider,
          useValue: {
            ...mock<StateProvider>(),
            getUser: jest.fn().mockReturnValue({ update: jest.fn(), state$: of({}) }),
          },
        },

        {
          provide: OrganizationApiServiceAbstraction,
          useValue: mock<OrganizationApiServiceAbstraction>(),
        },
        {
          provide: AuthRequestServiceAbstraction,
          useValue: mock<AuthRequestServiceAbstraction>(),
        },
        {
          provide: AutomaticUserConfirmationService,
          useValue: mock<AutomaticUserConfirmationService>(),
        },
        {
          provide: WebVaultExtensionPromptService,
          useValue: mock<WebVaultExtensionPromptService>(),
        },
        { provide: ActivatedRoute, useValue: mockActivatedRoute },
        { provide: CipherService, useValue: cipherServiceMock },
        { provide: CollectionService, useValue: collectionServiceMock },
        { provide: BillingAccountProfileStateService, useValue: billingMock },
        { provide: OrganizationService, useValue: organizationServiceMock },
        { provide: PolicyService, useValue: policyServiceMock },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: MessageListener, useValue: { allMessages$: EMPTY } },
        {
          provide: VaultOnboardingService,
          useValue: { vaultOnboardingState$: jest.fn().mockReturnValue({ state$: of([]) }) },
        },
        {
          provide: AccountService,
          useValue: {
            activeAccount$: of({
              id: TEST_USER_ID,
              email: "test@test.com",
              emailVerified: true,
              name: "Test",
            }),
          },
        },
        { provide: RestrictedItemTypesService, useValue: { restricted$: of([]) } },
        {
          provide: CipherArchiveService,
          useValue: {
            userCanArchive$: jest.fn().mockReturnValue(of(false)),
            showSubscriptionEndedMessaging$: jest.fn().mockReturnValue(of(false)),
            archivedCiphers$: jest.fn().mockReturnValue(of([])),
            userHasPremium$: jest.fn().mockReturnValue(of([])),
          },
        },
        {
          provide: VaultTimeoutSettingsService,
          useValue: { availableVaultTimeoutActions$: () => of([]) },
        },
        {
          provide: ProductSwitcherService,
          useValue: {
            products$: of({ bento: [], other: [] }),
            organizations$: of([]),
            providers$: of([]),
          },
        },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(VaultComponent, {
        set: {
          providers: [
            {
              provide: RoutedVaultFilterService,
              useValue: { filter$: routedFilterSubject },
            },
            {
              provide: RoutedVaultFilterBridgeService,
              useValue: {
                activeFilter$: of(new VaultFilter()),
                navigate: jest.fn(),
              },
            },
            {
              provide: DefaultCipherFormConfigService,
              useValue: {
                buildConfig: jest.fn().mockImplementation((mode) =>
                  Promise.resolve({
                    mode,
                    cipherType: mockCipher.type,
                    admin: false,
                    organizationDataOwnershipDisabled: true,
                    originalCipher: mockCipher,
                    collections: [],
                    organizations: [],
                    folders: [],
                  }),
                ),
              },
            },
            {
              provide: WebVaultPromptService,
              useValue: { conditionallyPromptUser: jest.fn() },
            },
            {
              provide: VaultItemsTransferService,
              useValue: mock<VaultItemsTransferService>(),
            },
            {
              provide: VaultCopyButtonsService,
              useValue: { showQuickCopyActions$: of(false) },
            },
            {
              provide: VaultBatchBarService,
              useValue: {
                completed$: EMPTY,
                selection: new SelectionModel<VaultItem<any>>(true, [], true),
                setConfig: jest.fn(),
                bulkArchive: jest.fn(),
                bulkUnarchive: jest.fn(),
                bulkRestore: jest.fn(),
                bulkDelete: jest.fn(),
                bulkMoveToFolder: jest.fn(),
                bulkAssignToCollections: jest.fn(),
                barVisible: signal(false),
              },
            },
            {
              provide: ASSIGN_COLLECTIONS_DIALOG,
              useValue: {
                open: jest.fn().mockResolvedValue(AssignCollectionsResult.Canceled),
              } satisfies AssignCollectionsDialogRef,
            },
            {
              provide: BULK_DELETE_DIALOG,
              useValue: {
                open: jest.fn().mockResolvedValue(BulkDeleteDialogResult.Canceled),
              } satisfies BulkDeleteDialogRef,
            },
          ],
        },
      })
      .overrideProvider(VaultBannersService, {
        useValue: mock<VaultBannersService>(),
      })
      .compileComponents();

    // Provide a scroll host so `bitScrollLayout` (used by nested table components) can resolve its
    // scrollable element and doesn't log a "can't find scroll host" error during tests.
    TestBed.inject(ScrollLayoutService).scrollableRef.set(
      new ElementRef(document.createElement("div")),
    );

    fixture = TestBed.createComponent(VaultComponent);
    component = fixture.componentInstance;
  });

  it("creates", () => {
    expect(component).toBeTruthy();
  });

  [
    { action: "view", formDetails: { mode: "view", formMode: "edit" } },
    { action: "edit", eventName: "editCipher", formDetails: { mode: "form", formMode: "edit" } },
    { action: "clone", eventName: "clone", formDetails: { mode: "form", formMode: "clone" } },
  ].forEach(({ action, eventName, formDetails }) => {
    describe(`${action} cipher`, () => {
      it(`${action}s cipher when from action query param when initializing`, async () => {
        queryParamsSubject.next({ action, itemId: TEST_CIPHER_ID });
        // recreate component to trigger constructor logic
        fixture = TestBed.createComponent(VaultComponent);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(openVaultItemDialogSpy).toHaveBeenCalled();

        const params = openVaultItemDialogSpy.mock.lastCall[1];
        expect(params.mode).toBe(formDetails.mode);
        expect(params.formConfig.mode).toBe(formDetails.formMode);
      });

      it(`${action}s cipher when from action query param when query param changes`, async () => {
        queryParamsSubject.next({});
        // recreate component to trigger constructor logic
        fixture = TestBed.createComponent(VaultComponent);
        fixture.detectChanges();

        expect(openVaultItemDialogSpy).not.toHaveBeenCalled();

        queryParamsSubject.next({ action, cipherId: TEST_CIPHER_ID });
        fixture.detectChanges();
        await fixture.whenStable();

        expect(openVaultItemDialogSpy).toHaveBeenCalled();
      });

      if (eventName) {
        it(`${action}s cipher from ${eventName} event`, async () => {
          const vaultItemsComponent = fixture.debugElement.query(By.directive(VaultItemsComponent))
            .componentInstance as VaultItemsComponent<CipherViewLike>;

          vaultItemsComponent.onEvent.emit({
            type: eventName,
            item: { id: TEST_CIPHER_ID },
          } as unknown as VaultItemEvent<CipherViewLike>);
          fixture.detectChanges();
          await fixture.whenStable();

          expect(openVaultItemDialogSpy).toHaveBeenCalled();
        });
      }

      describe("password reprompt", () => {
        let promptSpy: jest.SpyInstance;
        let navigateSpy: jest.SpyInstance;

        beforeEach(async () => {
          const passwordRepromptService = TestBed.inject(PasswordRepromptService);
          const router = TestBed.inject(Router);
          navigateSpy = jest.spyOn(router, "navigate").mockResolvedValue(true);
          promptSpy = jest
            .spyOn(passwordRepromptService, "showPasswordPrompt")
            .mockResolvedValue(true);

          mockCipher.reprompt = 1; // Require reprompt
          queryParamsSubject.next({ action, itemId: TEST_CIPHER_ID });
        });

        it("prompts the user for password reprompt if the cipher requires reprompt", async () => {
          fixture = TestBed.createComponent(VaultComponent);
          fixture.detectChanges();
          await fixture.whenStable();

          expect(promptSpy).toHaveBeenCalled();
        });

        it("resets the params when the user fails reprompt", async () => {
          promptSpy.mockResolvedValueOnce(false);

          fixture = TestBed.createComponent(VaultComponent);
          fixture.detectChanges();
          await fixture.whenStable();

          const params = navigateSpy.mock.calls[0][1];
          expect(params).toMatchObject({
            queryParams: {
              action: null,
              cipherId: null,
              itemId: null,
            },
          });
        });
      });
    });
  });

  describe("gated collection banner", () => {
    function banner(): HTMLElement | null {
      return fixture.nativeElement.querySelector("[data-testid='gated-collection-banner']");
    }

    function selectCollection(node: TreeNode<any> | undefined): void {
      (component as any).selectedCollection = node;
      fixture.detectChanges();
    }

    it("mounts the host's banner with the selected collection", () => {
      // `canEdit`/`canDelete` are here only because the same node feeds `app-vault-header` too.
      selectCollection(
        new TreeNode(
          {
            id: "collection-1",
            organizationId: "org-1",
            hasEnabledAccessRule: true,
            canEdit: () => false,
            canDelete: () => false,
          } as any,
          null,
        ),
      );

      expect(banner()?.textContent).toBe("true");
    });

    it("mounts nothing while no single collection is the active filter", () => {
      selectCollection(undefined);

      expect(banner()).toBeNull();
    });
  });

  describe("emptyState$", () => {
    async function emptyState() {
      return await firstValueFrom((component as any).emptyState$);
    }

    it("shows the My requests empty state, without Add item, for the My requests filter", async () => {
      routedFilterSubject.next({ controlledAccess: MY_REQUESTS_FILTER_ID });

      expect(await emptyState()).toEqual({
        title: "pamMyRequestsEmptyTitle",
        description: "pamMyRequestsEmptyDescription",
        icon: (component as any).userLockIcon,
      });
      expect((component as any).showAddCipherBtn).toBe(false);
    });

    it("falls back to the generic vault state for another controlled-access filter", async () => {
      routedFilterSubject.next({ controlledAccess: "privileged" });

      expect(await emptyState()).toEqual(expect.objectContaining({ title: "noItemsInVault" }));
      expect((component as any).showAddCipherBtn).toBe(true);
    });

    it("still resolves a type filter's empty state", async () => {
      routedFilterSubject.next({ type: "trash" });

      expect(await emptyState()).toEqual(expect.objectContaining({ title: "noItemsInTrash" }));
    });

    it("ignores an inherited object key smuggled in through the URL", async () => {
      routedFilterSubject.next({ controlledAccess: "constructor" });

      expect(await emptyState()).toEqual(expect.objectContaining({ title: "noItemsInVault" }));
      expect((component as any).showAddCipherBtn).toBe(true);
    });

    it("lets an active search win over the My requests empty state", async () => {
      routedFilterSubject.next({ controlledAccess: MY_REQUESTS_FILTER_ID });
      queryParamsSubject.next({ search: "prod" });

      expect(await emptyState()).toEqual(expect.objectContaining({ title: "noSearchResults" }));
    });
  });

  describe("narrowToControlledAccess", () => {
    const ciphers = [{ id: "a" }, { id: "b" }];

    function narrow(filter: RoutedVaultFilterModel): Promise<unknown> {
      return firstValueFrom((component as any).narrowToControlledAccess(ciphers, filter));
    }

    it("passes the list through when no host fills the seam", async () => {
      expect(await narrow({ controlledAccess: "privileged" })).toBe(ciphers);
    });

    it("hands the list to the host for the selected option", async () => {
      const narrow$ = jest.fn().mockReturnValue(of([ciphers[0]]));
      (component as any).controlledAccessFilter = { options$: of([]), narrow$ };

      expect(await narrow({ controlledAccess: "privileged" })).toEqual([ciphers[0]]);
      expect(narrow$).toHaveBeenCalledWith("privileged", ciphers);
    });

    it("passes the list through while no option is selected", async () => {
      const narrow$ = jest.fn();
      (component as any).controlledAccessFilter = { options$: of([]), narrow$ };

      expect(await narrow({})).toBe(ciphers);
      expect(narrow$).not.toHaveBeenCalled();
    });
  });

  describe("deleteCipher", () => {
    let toastSpy: jest.SpyInstance;
    let translateSpy: jest.SpyInstance;

    function cipher(overrides: Record<string, unknown> = {}): any {
      return { id: TEST_CIPHER_ID, edit: true, reprompt: 0, ...overrides };
    }

    beforeEach(() => {
      // The component resolves its own DialogService, so patch the field as other suites here do.
      (component as any).dialogService = { openSimpleDialog: jest.fn().mockResolvedValue(true) };
      toastSpy = jest.spyOn((component as any).toastService, "showToast");
      translateSpy = jest.spyOn((component as any).i18nService, "t");
    });

    it("shows an error toast when the delete is refused", async () => {
      const cipherService = TestBed.inject(CipherService);
      (cipherService.softDeleteWithServer as jest.Mock).mockRejectedValue(new Error("not found"));

      await component.deleteCipher(cipher());

      expect(translateSpy).toHaveBeenCalledWith("deleteItemError");
      expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
      expect(toastSpy).not.toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
    });

    it("names the reason when a restricted cipher's delete is refused", async () => {
      const cipherService = TestBed.inject(CipherService);
      (cipherService.softDeleteWithServer as jest.Mock).mockRejectedValue(new Error("not found"));

      await component.deleteCipher(cipher({ partial: true }));

      expect(translateSpy).toHaveBeenCalledWith("restrictedItemChangeRefused");
      expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
    });

    it("reports success when the delete lands", async () => {
      const cipherService = TestBed.inject(CipherService);
      (cipherService.softDeleteWithServer as jest.Mock).mockResolvedValue(undefined);

      await component.deleteCipher(cipher());

      expect(translateSpy).toHaveBeenCalledWith("deletedItem");
      expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
      expect(toastSpy).not.toHaveBeenCalledWith(expect.objectContaining({ variant: "error" }));
    });
  });

  describe("editCipherAttachments", () => {
    const ORGANIZATION_ID = "org-1";

    let openAttachmentsSpy: jest.SpyInstance;
    let getFeatureFlag: jest.Mock;
    let hasPremiumOrShowUpgradeNudge: jest.Mock;
    let promptForPremium: jest.Mock;
    let send: jest.Mock;

    function cipher(overrides: Record<string, unknown> = {}): any {
      return { id: TEST_CIPHER_ID, edit: true, reprompt: 0, ...overrides };
    }

    function setUpgradePathsFlag(enabled: boolean) {
      getFeatureFlag.mockImplementation(
        async (flag: FeatureFlag) =>
          enabled && flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths,
      );
    }

    beforeEach(() => {
      openAttachmentsSpy = jest.spyOn(AttachmentsV2Component, "open").mockReturnValue({
        closed: of(undefined),
      } as unknown as ReturnType<typeof AttachmentsV2Component.open>);
      getFeatureFlag = TestBed.inject(ConfigService).getFeatureFlag as jest.Mock;
      hasPremiumOrShowUpgradeNudge = TestBed.inject(PremiumUpgradeNudgeService)
        .hasPremiumOrShowUpgradeNudge as jest.Mock;
      promptForPremium = TestBed.inject(PremiumUpgradePromptService).promptForPremium as jest.Mock;
      send = TestBed.inject(MessagingService).send as jest.Mock;
    });

    afterEach(() => {
      openAttachmentsSpy.mockRestore();
    });

    it("prompts for premium and does not open attachments when the flag is off", async () => {
      setUpgradePathsFlag(false);

      await component.editCipherAttachments(cipher());

      expect(promptForPremium).toHaveBeenCalledTimes(1);
      expect(hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      expect(openAttachmentsSpy).not.toHaveBeenCalled();
    });

    it("shows the attachments nudge and does not open attachments when the flag is on", async () => {
      setUpgradePathsFlag(true);
      hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);

      await component.editCipherAttachments(cipher());

      expect(hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(ATTACHMENTS_NUDGE_OPTIONS);
      expect(promptForPremium).not.toHaveBeenCalled();
      expect(openAttachmentsSpy).not.toHaveBeenCalled();
    });

    it("opens attachments when the nudge gate resolves true", async () => {
      setUpgradePathsFlag(true);
      hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);

      await component.editCipherAttachments(cipher());

      expect(hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(ATTACHMENTS_NUDGE_OPTIONS);
      expect(promptForPremium).not.toHaveBeenCalled();
      expect(openAttachmentsSpy).toHaveBeenCalledTimes(1);
    });

    it("does not open attachments when the flag read fails", async () => {
      getFeatureFlag.mockRejectedValue(new Error("flag read failed"));

      await expect(component.editCipherAttachments(cipher())).rejects.toThrow("flag read failed");

      expect(hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      expect(promptForPremium).not.toHaveBeenCalled();
      expect(openAttachmentsSpy).not.toHaveBeenCalled();
    });

    it("does not open attachments when the nudge check fails", async () => {
      setUpgradePathsFlag(true);
      hasPremiumOrShowUpgradeNudge.mockRejectedValue(new Error("premium read failed"));

      await expect(component.editCipherAttachments(cipher())).rejects.toThrow(
        "premium read failed",
      );

      expect(promptForPremium).not.toHaveBeenCalled();
      expect(openAttachmentsSpy).not.toHaveBeenCalled();
    });

    it("opens attachments for a Premium user without reading the flag", async () => {
      setUpgradePathsFlag(true);
      (component as any).canAccessPremium = true;

      await component.editCipherAttachments(cipher());

      expect(getFeatureFlag).not.toHaveBeenCalledWith(FeatureFlag.PM42214_FeatureBasedUpgradePaths);
      expect(hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      expect(promptForPremium).not.toHaveBeenCalled();
      expect(openAttachmentsSpy).toHaveBeenCalledTimes(1);
    });

    it.each([true, false])(
      "sends the organization upgrade for an organization without storage when the flag is %s",
      async (enabled) => {
        setUpgradePathsFlag(enabled);
        (TestBed.inject(OrganizationService).organizations$ as jest.Mock).mockReturnValue(
          of([{ id: ORGANIZATION_ID, maxStorageGb: 0 } as Organization]),
        );

        await component.editCipherAttachments(cipher({ organizationId: ORGANIZATION_ID }));

        expect(send).toHaveBeenCalledWith("upgradeOrganization", {
          organizationId: ORGANIZATION_ID,
        });
        expect(getFeatureFlag).not.toHaveBeenCalledWith(
          FeatureFlag.PM42214_FeatureBasedUpgradePaths,
        );
        expect(hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
        expect(promptForPremium).not.toHaveBeenCalled();
        expect(openAttachmentsSpy).not.toHaveBeenCalled();
      },
    );
  });

  describe("viewCipherById", () => {
    // viewCipherById awaits the dialog's `closed` stream, which the mock never completes.
    async function openAndFlush(): Promise<void> {
      void component.viewCipherById(TEST_CIPHER_ID);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    it("opens the cipher from local state", async () => {
      await openAndFlush();

      expect(openVaultItemDialogSpy).toHaveBeenCalled();
      const params = openVaultItemDialogSpy.mock.lastCall[1];
      expect(params.formConfig.originalCipher).toBe(mockCipher);
    });
  });

  describe("addCollection", () => {
    let dialogOpen: jest.Mock;

    const buildOrg = (id: string, overrides: Partial<Organization> = {}) =>
      ({
        id,
        name: id,
        canCreateNewCollections: true,
        isProviderUser: false,
        ...overrides,
      }) as Organization;

    beforeEach(() => {
      dialogOpen = jest.fn().mockReturnValue({
        closed: of(undefined),
      } as unknown as DialogRef<unknown, unknown>);
      (component as any).dialogService = { open: dialogOpen };
    });

    it("defaults the organization to the active filter's organization when one is selected", async () => {
      (component as any).allOrganizations = [buildOrg("org-1"), buildOrg("org-2")];
      component.activeFilter = { organizationId: "org-2" } as unknown as VaultFilter;

      await component.addCollection();

      expect(dialogOpen).toHaveBeenCalled();
      const config = dialogOpen.mock.lastCall[1];
      expect(config.data.organizationId).toBe("org-2");
    });

    it("falls back to the first eligible organization when the individual vault is selected", async () => {
      (component as any).allOrganizations = [buildOrg("org-1"), buildOrg("org-2")];
      component.activeFilter = { organizationId: "MyVault" } as unknown as VaultFilter;

      await component.addCollection();

      const config = dialogOpen.mock.lastCall[1];
      expect(config.data.organizationId).toBe("org-1");
    });

    it("falls back to the first eligible organization when no organization filter is selected", async () => {
      (component as any).allOrganizations = [buildOrg("org-1"), buildOrg("org-2")];
      component.activeFilter = { organizationId: null } as unknown as VaultFilter;

      await component.addCollection();

      const config = dialogOpen.mock.lastCall[1];
      expect(config.data.organizationId).toBe("org-1");
    });

    it("falls back to the first eligible organization when the filtered organization cannot create collections", async () => {
      (component as any).allOrganizations = [
        buildOrg("org-1"),
        buildOrg("org-2", { canCreateNewCollections: false }),
      ];
      component.activeFilter = { organizationId: "org-2" } as unknown as VaultFilter;

      await component.addCollection();

      const config = dialogOpen.mock.lastCall[1];
      expect(config.data.organizationId).toBe("org-1");
    });
  });

  describe("addCipher", () => {
    const buildOrg = (id: string, overrides: Partial<Organization> = {}) =>
      ({
        id,
        name: id,
        enabled: true,
        ...overrides,
      }) as Organization;

    it("opens the vault item dialog when the target organization is enabled", async () => {
      (component as any).allOrganizations = [buildOrg("org-1", { enabled: true })];
      component.activeFilter = { organizationId: "org-1" } as unknown as VaultFilter;

      // The dialog's `closed` observable never emits in this test setup, so avoid
      // awaiting the full `addCipher()` call (which awaits dialog closure) and instead
      // flush pending microtasks until the dialog has been opened.
      void component.addCipher();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(openVaultItemDialogSpy).toHaveBeenCalled();
    });

    it("opens the vault item dialog when no organization is selected (individual vault)", async () => {
      (component as any).allOrganizations = [];
      component.activeFilter = { organizationId: "MyVault" } as unknown as VaultFilter;

      void component.addCipher();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(openVaultItemDialogSpy).toHaveBeenCalled();
    });

    it("does NOT open the vault item dialog when the target organization is suspended (disabled)", async () => {
      (component as any).allOrganizations = [buildOrg("org-1", { enabled: false })];
      component.activeFilter = { organizationId: "org-1" } as unknown as VaultFilter;

      await component.addCipher();

      expect(openVaultItemDialogSpy).not.toHaveBeenCalled();
    });
  });
});
