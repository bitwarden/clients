import { CommonModule } from "@angular/common";
import { ComponentFixture, fakeAsync, TestBed, tick } from "@angular/core/testing";
import { ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import {
  CollectionView,
  CollectionType,
  CollectionTypes,
} from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { Option, SelectComponent } from "@bitwarden/components";

import {
  CipherFormConfig,
  OptionalInitialValues,
} from "../../abstractions/cipher-form-config.service";
import { CipherFormContainer } from "../../cipher-form-container";

import { ItemDetailsSectionComponent } from "./item-details-section.component";

const createMockCollection = (
  id: string,
  name: string,
  organizationId: string,
  readOnly = false,
  canEdit = true,
  type: CollectionType = CollectionTypes.DefaultUserCollection,
): CollectionView => {
  const cv = new CollectionView({
    name,
    organizationId: organizationId as OrganizationId,
    id: id as CollectionId,
  });
  cv.readOnly = readOnly;
  cv.manage = true;
  cv.type = type;
  cv.externalId = "";
  cv.hidePasswords = false;
  cv.assigned = true;
  cv.canEditName = jest.fn().mockReturnValue(true);
  cv.canEditItems = jest.fn().mockReturnValue(canEdit);
  cv.canEdit = jest.fn();
  cv.canDelete = jest.fn();
  cv.canViewCollectionInfo = jest.fn();

  return cv;
};

describe("ItemDetailsSectionComponent", () => {
  let component: ItemDetailsSectionComponent;
  let fixture: ComponentFixture<ItemDetailsSectionComponent>;
  let cipherFormProvider: MockProxy<CipherFormContainer>;
  let i18nService: MockProxy<I18nService>;
  let mockConfigService: MockProxy<ConfigService>;
  let mockPolicyService: MockProxy<PolicyService>;
  let mockPlatformUtilsService: MockProxy<PlatformUtilsService>;
  let mockCipherArchiveService: MockProxy<CipherArchiveService>;
  let mockAvatarService: MockProxy<AvatarService>;
  let mockSyncService: MockProxy<SyncService>;
  let mockVaultSettingsService: MockProxy<VaultSettingsService>;
  let lastSync$: BehaviorSubject<Date | null>;
  let defaultItemOrganizationId$: BehaviorSubject<OrganizationId | null>;
  let defaultItemCollectionId$: BehaviorSubject<CollectionId | null>;

  const userId = "user-1" as UserId;
  const getInitialCipherView = jest.fn<CipherView | null, []>(() => null);
  const initializedWithCachedCipher = jest.fn(() => false);
  const disableFormFields = jest.fn();
  const enableFormFields = jest.fn();

  beforeEach(async () => {
    getInitialCipherView.mockClear();
    initializedWithCachedCipher.mockClear();
    disableFormFields.mockClear();
    enableFormFields.mockClear();

    cipherFormProvider = mock<CipherFormContainer>({
      getInitialCipherView,
      initializedWithCachedCipher,
      disableFormFields,
      enableFormFields,
    });
    i18nService = mock<I18nService>();
    i18nService.collator = {
      compare: (a: string, b: string) => a.localeCompare(b),
    } as Intl.Collator;

    mockConfigService = mock<ConfigService>();
    mockConfigService.getFeatureFlag$.mockReturnValue(of(false));
    i18nService.t.calledWith("myVault").mockReturnValue("My vault");
    mockPolicyService = mock<PolicyService>();
    mockPolicyService.policiesByType$.mockReturnValue(of([]));
    mockPlatformUtilsService = mock<PlatformUtilsService>();
    mockCipherArchiveService = mock<CipherArchiveService>();
    mockAvatarService = mock<AvatarService>();
    mockAvatarService.getUserAvatarColor$.mockReturnValue(of("#175ddc"));
    lastSync$ = new BehaviorSubject<Date | null>(new Date("2026-01-01T00:00:00.000Z"));
    mockSyncService = mock<SyncService>();
    mockSyncService.lastSync$.mockReturnValue(lastSync$);
    defaultItemOrganizationId$ = new BehaviorSubject<OrganizationId | null>(null);
    defaultItemCollectionId$ = new BehaviorSubject<CollectionId | null>(null);
    mockVaultSettingsService = mock<VaultSettingsService>();
    Object.assign(mockVaultSettingsService, {
      defaultItemOrganizationId$,
      defaultItemCollectionId$,
    });
    mockVaultSettingsService.setDefaultItemOrganizationId.mockResolvedValue();
    mockVaultSettingsService.setDefaultItemCollectionId.mockResolvedValue();

    await TestBed.configureTestingModule({
      imports: [ItemDetailsSectionComponent, CommonModule, ReactiveFormsModule],
      providers: [
        { provide: CipherFormContainer, useValue: cipherFormProvider },
        { provide: I18nService, useValue: i18nService },
        {
          provide: AccountService,
          useValue: mockAccountServiceWith(userId, { email: "test@example.com" }),
        },
        { provide: AvatarService, useValue: mockAvatarService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: PolicyService, useValue: mockPolicyService },
        { provide: PlatformUtilsService, useValue: mockPlatformUtilsService },
        { provide: CipherArchiveService, useValue: mockCipherArchiveService },
        { provide: SyncService, useValue: mockSyncService },
        { provide: VaultSettingsService, useValue: mockVaultSettingsService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ItemDetailsSectionComponent);
    component = fixture.componentInstance;
    component.config = {
      collections: [],
      organizations: [],
      folders: [],
    } as CipherFormConfig;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  describe("ngOnInit", () => {
    it("should initialize with a null organizationId when no organizations are available for ownership and organization data ownership is enabled", async () => {
      component.config.organizationDataOwnershipDisabled = false;
      component.config.organizations = [];

      await expect(component.ngOnInit()).resolves.not.toThrow();

      expect(component.itemDetailsForm.controls.organizationId.value).toBeNull();
    });

    it("should initialize form with default values if no originalCipher is provided", fakeAsync(async () => {
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1" } as Organization];
      await component.ngOnInit();
      tick();

      expect(cipherFormProvider.patchCipher).toHaveBeenCalled();
      const patchFn = cipherFormProvider.patchCipher.mock.lastCall![0];

      const updatedCipher = patchFn(new CipherView());

      expect(updatedCipher.name).toBe("");
      expect(updatedCipher.organizationId).toBeNull();
      expect(updatedCipher.folderId).toBeNull();
      expect(updatedCipher.collectionIds).toEqual([]);
      expect(updatedCipher.favorite).toBe(false);
    }));

    it("should initialize form with values from originalCipher if provided", fakeAsync(async () => {
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1" } as Organization];
      component.config.collections = [
        createMockCollection("col1", "Collection 1", "org1") as CollectionView,
      ];

      getInitialCipherView.mockReturnValueOnce({
        name: "cipher1",
        organizationId: "org1",
        folderId: "folder1",
        collectionIds: ["col1"],
        favorite: true,
      } as CipherView);

      await component.ngOnInit();
      tick();

      expect(cipherFormProvider.patchCipher).toHaveBeenCalled();
      const patchFn = cipherFormProvider.patchCipher.mock.lastCall![0];

      const updatedCipher = patchFn(new CipherView());

      expect(updatedCipher.name).toBe("cipher1");
      expect(updatedCipher.organizationId).toBe("org1");
      expect(updatedCipher.folderId).toBe("folder1");
      expect(updatedCipher.collectionIds).toEqual(["col1"]);
      expect(updatedCipher.favorite).toBe(true);
    }));

    it("should disable organizationId control if ownership change is not allowed", async () => {
      component.config.organizationDataOwnershipDisabled = false;
      component.config.organizations = [{ id: "org1" } as Organization];
      jest.spyOn(component, "allowOwnershipChange", "get").mockReturnValue(false);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.disabled).toBe(true);
    });
  });

  describe("toggleFavorite", () => {
    it("should toggle the favorite control value", () => {
      component.itemDetailsForm.controls.favorite.setValue(false);
      component.toggleFavorite();
      expect(component.itemDetailsForm.controls.favorite.value).toBe(true);
      component.toggleFavorite();
      expect(component.itemDetailsForm.controls.favorite.value).toBe(false);
    });
  });

  describe("favoriteIcon", () => {
    it("should return the correct icon based on favorite value", () => {
      component.itemDetailsForm.controls.favorite.setValue(false);
      expect(component.favoriteIcon).toBe("bwi-star");
      component.itemDetailsForm.controls.favorite.setValue(true);
      expect(component.favoriteIcon).toBe("bwi-star-f");
    });
  });

  describe("allowOwnershipChange", () => {
    it("should not allow ownership change if in edit mode and the cipher is owned by an organization", () => {
      component.config.mode = "edit";
      fixture.componentRef.setInput("originalCipherView", {
        organizationId: "org1",
      } as CipherView);

      expect(component.allowOwnershipChange).toBe(false);
    });

    it("should allow ownership change if organization data ownership is disabled and there is at least one organization", () => {
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1", name: "org1" } as Organization];
      fixture.detectChanges();
      expect(component.allowOwnershipChange).toBe(true);
    });

    it("should allow ownership change if organization data ownership is enabled but there is more than one organization", () => {
      component.config.organizationDataOwnershipDisabled = false;
      component.config.organizations = [
        { id: "org1", name: "org1" } as Organization,
        { id: "org2", name: "org2" } as Organization,
      ];
      fixture.detectChanges();
      expect(component.allowOwnershipChange).toBe(true);
    });
  });

  describe("defaultOwner", () => {
    it("should return null if organization data ownership is disabled", () => {
      component.config.organizationDataOwnershipDisabled = true;
      expect(component.defaultOwner).toBeNull();
    });

    it("should return the first organization id if organization data ownership is enabled", () => {
      component.config.organizationDataOwnershipDisabled = false;
      component.config.organizations = [{ id: "org1", name: "Organization 1" } as Organization];
      fixture.detectChanges();
      expect(component.defaultOwner).toBe("org1");
    });
  });

  describe("showOrganizationDataOwnershipOption", () => {
    it("should show organization data ownership when the configuration allows", async () => {
      component.config.mode = "edit";
      component.config.organizationDataOwnershipDisabled = true;
      fixture.componentRef.setInput("originalCipherView", {} as CipherView);
      component.config.organizations = [{ id: "134-433-22" } as Organization];
      fixture.detectChanges();
      await fixture.whenStable();

      const select = fixture.debugElement.query(By.directive(SelectComponent));
      const { value, label } = select.componentInstance.items()[0];

      expect(value).toBeNull();
      expect(label).toBe("My vault");
    });

    it("should show organization data ownership when the control is disabled", async () => {
      component.config.mode = "edit";
      component.config.organizationDataOwnershipDisabled = false;
      fixture.componentRef.setInput("originalCipherView", {} as CipherView);
      component.config.organizations = [{ id: "134-433-22" } as Organization];
      await component.ngOnInit();
      fixture.detectChanges();
      await fixture.whenStable();

      const select = fixture.debugElement.query(By.directive(SelectComponent));

      const { value, label } = select.componentInstance.items()[0];
      expect(value).toBeNull();
      expect(label).toBe("My vault");
    });
  });

  describe("showOwnership", () => {
    it("should return true if ownership change is allowed or in edit mode with at least one organization", () => {
      component.config.organizationDataOwnershipDisabled = true;
      jest.spyOn(component, "allowOwnershipChange", "get").mockReturnValue(true);
      expect(component.showOwnership).toBe(true);

      jest.spyOn(component, "allowOwnershipChange", "get").mockReturnValue(false);
      component.config.mode = "edit";
      component.config.organizations = [{ id: "org1" } as Organization];
      fixture.detectChanges();
      expect(component.showOwnership).toBe(true);
    });

    it("should hide the ownership control if showOwnership is false", async () => {
      component.config.organizationDataOwnershipDisabled = true;
      jest.spyOn(component, "showOwnership", "get").mockReturnValue(false);
      fixture.detectChanges();
      await fixture.whenStable();
      const ownershipControl = fixture.nativeElement.querySelector(
        "bit-select[formcontrolname='organizationId']",
      );
      expect(ownershipControl).toBeNull();
    });

    it("should show the ownership control if showOwnership is true", async () => {
      component.config.organizationDataOwnershipDisabled = true;
      jest.spyOn(component, "allowOwnershipChange", "get").mockReturnValue(true);
      fixture.detectChanges();
      await fixture.whenStable();
      const ownershipControl = fixture.nativeElement.querySelector(
        "bit-select[formcontrolname='organizationId']",
      );
      expect(ownershipControl).not.toBeNull();
    });
  });

  describe("cloneMode", () => {
    beforeEach(() => {
      component.config.mode = "clone";
    });

    it("should append '- Clone' to the title if in clone mode", async () => {
      component.config.organizationDataOwnershipDisabled = true;
      const cipher = {
        name: "cipher1",
        organizationId: null,
        folderId: null,
        collectionIds: null,
        favorite: false,
      } as CipherView;

      getInitialCipherView.mockReturnValueOnce(cipher);

      i18nService.t.calledWith("clone").mockReturnValue("Clone");

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.name.value).toBe("cipher1 - Clone");
    });

    it("does not append clone when the cipher was populated from the cache", async () => {
      component.config.organizationDataOwnershipDisabled = true;
      const cipher = {
        name: "from cache cipher",
        organizationId: null,
        folderId: null,
        collectionIds: null,
        favorite: false,
      } as CipherView;

      getInitialCipherView.mockReturnValueOnce(cipher);

      initializedWithCachedCipher.mockReturnValueOnce(true);

      i18nService.t.calledWith("clone").mockReturnValue("Clone");

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.name.value).toBe("from cache cipher");
    });

    it("should select the first organization if organization data ownership is enabled", async () => {
      const updatedCipher = {
        name: "cipher1",
        organizationId: null,
        folderId: null,
        collectionIds: [],
        favorite: false,
      } as CipherView;
      component.config.organizationDataOwnershipDisabled = false;
      component.config.organizations = [
        { id: "org1", name: "org1" } as Organization,
        { id: "org2", name: "org2" } as Organization,
      ];

      fixture.componentRef.setInput("originalCipherView", updatedCipher);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org1");
    });
  });

  describe("collectionOptions", () => {
    it("should reset and disable/hide collections control when no organization is selected", async () => {
      component.config.organizationDataOwnershipDisabled = true;
      component.itemDetailsForm.controls.organizationId.setValue(null);

      fixture.detectChanges();
      await fixture.whenStable();

      const collectionSelect = fixture.nativeElement.querySelector(
        "bit-multi-select[formcontrolname='collectionIds']",
      );

      expect(component.itemDetailsForm.controls.collectionIds.value).toEqual(null);
      expect(component.itemDetailsForm.controls.collectionIds.disabled).toBe(true);
      expect(collectionSelect).toBeNull();
    });

    it("should enable/show collection control when an organization is selected", fakeAsync(() => {
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1" } as Organization];
      component.config.collections = [
        createMockCollection("col1", "Collection 1", "org1") as CollectionView,
        createMockCollection("col2", "Collection 2", "org1") as CollectionView,
      ];

      fixture.detectChanges();
      tick();

      component.itemDetailsForm.controls.organizationId.setValue("org1");

      tick();
      fixture.detectChanges();

      const collectionSelect = fixture.nativeElement.querySelector(
        "bit-multi-select[formcontrolname='collectionIds']",
      );

      expect(component.itemDetailsForm.controls.collectionIds.enabled).toBe(true);
      expect(collectionSelect).not.toBeNull();
    }));

    it("should set collectionIds to originalCipher collections on first load", async () => {
      component.config.mode = "clone";
      getInitialCipherView.mockReturnValueOnce({
        name: "cipher1",
        organizationId: "org1",
        folderId: "folder1",
        collectionIds: ["col1", "col2"],
        favorite: true,
      } as CipherView);
      component.config.organizations = [{ id: "org1" } as Organization];
      component.config.collections = [
        createMockCollection("col1", "Collection 1", "org1") as CollectionView,
        createMockCollection("col2", "Collection 2", "org1") as CollectionView,
        createMockCollection("col3", "Collection 3", "org1") as CollectionView,
      ];

      fixture.detectChanges();
      await fixture.whenStable();

      expect(cipherFormProvider.patchCipher).toHaveBeenCalled();
      const patchFn = cipherFormProvider.patchCipher.mock.lastCall![0];

      const updatedCipher = patchFn(new CipherView());

      expect(updatedCipher.collectionIds).toEqual(["col1", "col2"]);
    });

    it("should automatically select the first collection if only one is available", async () => {
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1" } as Organization];
      component.config.collections = [
        createMockCollection("col1", "Collection 1", "org1") as CollectionView,
      ];

      fixture.detectChanges();
      await fixture.whenStable();

      component.itemDetailsForm.controls.organizationId.setValue("org1");

      fixture.detectChanges();
      await fixture.whenStable();

      expect(component.itemDetailsForm.controls.collectionIds.value).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "col1" })]),
      );
    });

    it("should show readonly hint if readonly collections are present", async () => {
      component.config.mode = "edit";
      const updatedCipher = {
        name: "cipher1",
        organizationId: "org1",
        folderId: "folder1",
        collectionIds: ["col1", "col2", "col3"],
        favorite: true,
      } as CipherView;
      getInitialCipherView.mockReturnValueOnce(updatedCipher);

      fixture.componentRef.setInput("originalCipherView", updatedCipher);

      component.config.organizations = [{ id: "org1" } as Organization];
      component.config.collections = [
        createMockCollection("col1", "Collection 1", "org1", true, false) as CollectionView,
        createMockCollection("col2", "Collection 2", "org1", true, false) as CollectionView,
        createMockCollection("col3", "Collection 3", "org1", true) as CollectionView,
      ];

      await component.ngOnInit();
      fixture.detectChanges();

      const collectionHint = fixture.nativeElement.querySelector(
        "bit-hint[data-testid='view-only-hint']",
      );

      expect(collectionHint).not.toBeNull();
    });

    it("should allow all collections to be altered when `config.admin` is true", async () => {
      component.config.admin = true;
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1" } as Organization];
      component.config.collections = [
        createMockCollection("col1", "Collection 1", "org1", true, false) as CollectionView,
        createMockCollection("col2", "Collection 2", "org1", true, false) as CollectionView,
        createMockCollection("col3", "Collection 3", "org1", false, false) as CollectionView,
      ];

      fixture.detectChanges();
      await fixture.whenStable();

      component.itemDetailsForm.controls.organizationId.setValue("org1");

      fixture.detectChanges();
      await fixture.whenStable();

      expect(component["collectionOptions"].map((c) => c.id)).toEqual(["col1", "col2", "col3"]);
    });

    it("should exclude default collections when the cipher is only assigned to shared collections", async () => {
      component.config.admin = false;
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1" } as Organization];
      component.config.collections = new Array(4)
        .fill(null)
        .map((_, i) => i + 1)
        .map(
          (i) =>
            createMockCollection(
              `col${i}`,
              `Collection ${i}`,
              "org1",
              false,
              false,
              i < 4 ? CollectionTypes.SharedCollection : CollectionTypes.DefaultUserCollection,
            ) as CollectionView,
        );
      const updatedCipher = {
        name: "cipher1",
        organizationId: "org1",
        folderId: "folder1",
        collectionIds: ["col2", "col3"],
        favorite: true,
      } as CipherView;

      fixture.componentRef.setInput("originalCipherView", updatedCipher);

      fixture.detectChanges();
      await fixture.whenStable();

      component.itemDetailsForm.controls.organizationId.setValue("org1");

      fixture.detectChanges();
      await fixture.whenStable();

      expect(component["collectionOptions"].map((c) => c.id)).toEqual(["col1", "col2", "col3"]);
    });

    it("names the member's own My items collection from i18n and keeps other members' emails", async () => {
      i18nService.t.calledWith("myItemsV2").mockReturnValue("My items");
      component.config.admin = true;
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1" } as Organization];
      const ownMyItems = createMockCollection("col1", "My Items", "org1");
      const otherMyItems = Object.assign(createMockCollection("col2", "My Items", "org1"), {
        defaultUserCollectionEmail: "member@example.com",
      });
      const shared = createMockCollection(
        "col3",
        "Engineering",
        "org1",
        false,
        true,
        CollectionTypes.SharedCollection,
      );
      component.config.collections = [ownMyItems, otherMyItems, shared];

      fixture.detectChanges();
      await fixture.whenStable();

      component.itemDetailsForm.controls.organizationId.setValue("org1");

      fixture.detectChanges();
      await fixture.whenStable();

      expect(
        component["collectionOptions"].map(({ id, listName, labelName }) => ({
          id,
          listName,
          labelName,
        })),
      ).toEqual([
        { id: "col1", listName: "My items", labelName: "My items" },
        { id: "col2", listName: "member@example.com", labelName: "member@example.com" },
        { id: "col3", listName: "Engineering", labelName: "Engineering" },
      ]);
    });
  });

  describe("readonlyCollections", () => {
    beforeEach(() => {
      component.config.mode = "edit";
      component.config.admin = true;
      component.config.collections = [
        createMockCollection("col1", "Collection 1", "org1", true, false) as CollectionView,
        createMockCollection("col2", "Collection 2", "org1", false, true) as CollectionView,
        createMockCollection("col3", "Collection 3", "org1", true, false) as CollectionView,
      ];

      const currentCipher = {
        name: "cipher1",
        organizationId: "org1",
        folderId: "folder1",
        collectionIds: ["col1", "col2", "col3"],
        favorite: true,
      } as CipherView;

      fixture.componentRef.setInput("originalCipherView", currentCipher);

      getInitialCipherView.mockReturnValue(component.originalCipherView());

      component.config.organizations = [{ id: "org1" } as Organization];
    });

    it("should not show collections as readonly when `config.admin` is true", async () => {
      component.config.isAdminConsole = true;
      await component.ngOnInit();
      fixture.detectChanges();

      // Filters out all collections
      expect(component["readOnlyCollections"]).toEqual([]);

      // Non-admin, keep readonly collections
      component.config.admin = false;

      await component.ngOnInit();
      fixture.detectChanges();
      expect(component["readOnlyCollectionsNames"]).toEqual(["Collection 1", "Collection 3"]);
    });
  });

  describe("organizationOptions", () => {
    it("should sort the organizations by name", async () => {
      component.config.mode = "edit";
      component.config.organizations = [
        { id: "org2", name: "org2" } as Organization,
        { id: "org1", name: "org1" } as Organization,
      ];

      fixture.componentRef.setInput("originalCipherView", {} as CipherView);

      await component.ngOnInit();
      fixture.detectChanges();
      await fixture.whenStable();

      const select = fixture.debugElement.query(By.directive(SelectComponent));
      const { label } = select.componentInstance.items()[0];

      expect(label).toBe("org1");
    });
  });

  describe("getDefaultCollectionId", () => {
    it("returns matching default when flag & policy match without re-querying policyService", async () => {
      const def = createMockCollection("def1", "Def", "orgA");
      component.config.collections = [def] as CollectionView[];
      component.config.organizationDataOwnershipDisabled = false;
      component.config.initialValues = { collectionIds: [] } as OptionalInitialValues;
      mockConfigService.getFeatureFlag.mockResolvedValue(true);
      mockPolicyService.policiesByType$.mockReturnValue(of([{ organizationId: "orgA" } as Policy]));

      await component.ngOnInit();
      const id = (component as any).getDefaultCollectionId("orgA");
      expect(id).toEqual("def1");
      expect(mockPolicyService.policiesByType$).toHaveBeenCalledTimes(1);
    });

    it("returns undefined when no default found", async () => {
      component.config.collections = [createMockCollection("c1", "C1", "orgB")] as CollectionView[];
      component.config.initialValues = { collectionIds: [] } as OptionalInitialValues;
      mockConfigService.getFeatureFlag.mockResolvedValue(true);
      mockPolicyService.policiesByType$.mockReturnValue(of([{ organizationId: "orgA" } as Policy]));

      await component.ngOnInit();
      const result = (component as any).getDefaultCollectionId("orgA");
      expect(result).toBeUndefined();
      expect(mockPolicyService.policiesByType$).toHaveBeenCalledTimes(1);
    });
  });

  describe("initFromExistingCipher", () => {
    it("should set organizationId to null when prefillCipher.organizationId is undefined", async () => {
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1" } as Organization];

      const prefillCipher = {
        name: "Test Cipher",
        organizationId: undefined,
        folderId: null,
        collectionIds: [],
        favorite: false,
      } as unknown as CipherView;

      getInitialCipherView.mockReturnValueOnce(prefillCipher);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBeNull();
    });

    it("should preserve organizationId when prefillCipher.organizationId has a value", async () => {
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [{ id: "org1", name: "Organization 1" } as Organization];

      const prefillCipher = {
        name: "Test Cipher",
        organizationId: "org1",
        folderId: null,
        collectionIds: [],
        favorite: false,
      } as unknown as CipherView;

      getInitialCipherView.mockReturnValueOnce(prefillCipher);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org1");
    });

    it("should not disable the collections control when the cipher has no id", async () => {
      // Regression test: setCollectionControlState() checks edit/viewPassword to determine
      // if the collection control should be disabled. These flags are only meaningful for
      // server-fetched ciphers. A cipher without an id (e.g. one being created, or an
      // in-progress cipher restored from the popup's view cache) will have edit=false as
      // a default, which would incorrectly disable the control. The guard on `id` ensures
      // the permission check is skipped for unsaved ciphers.
      component.config.mode = "add";
      component.config.organizationDataOwnershipDisabled = true;
      component.config.organizations = [
        {
          id: "org1",
          name: "Organization 1",
          canEditAllCiphers: false,
          allowAdminAccessToAllCollectionItems: true,
        } as unknown as Organization,
      ];
      component.config.collections = [
        createMockCollection("col1", "Collection 1", "org1") as CollectionView,
      ];

      // No id — unsaved cipher with edit=false defaults that would fail the permission check
      const unsavedCipher = {
        name: "My New Item",
        organizationId: "org1",
        folderId: null,
        collectionIds: ["col1"],
        favorite: false,
        edit: false,
        viewPassword: true,
      } as unknown as CipherView;

      getInitialCipherView.mockReturnValue(unsavedCipher);
      initializedWithCachedCipher.mockReturnValue(true);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.collectionIds.disabled).toBe(false);
    });
  });

  describe("form status when editing a cipher", () => {
    beforeEach(() => {
      component.config.mode = "edit";
      component.config.originalCipher = new Cipher();

      const updatedCipher = {
        name: "cipher1",
        organizationId: null,
        folderId: "folder1",
        collectionIds: ["col1", "col2", "col3"],
        favorite: true,
      } as unknown as CipherView;

      fixture.componentRef.setInput("originalCipherView", updatedCipher);
    });

    describe("when personal ownership is not allowed", () => {
      beforeEach(() => {
        component.config.organizationDataOwnershipDisabled = false; // disallow personal ownership
        component.config.organizations = [{ id: "orgId" } as Organization];
      });

      describe("cipher does not belong to an organization", () => {
        beforeEach(() => {
          getInitialCipherView.mockReturnValue(component.originalCipherView()!);
        });

        it("enables organizationId", async () => {
          await component.ngOnInit();

          expect(component.itemDetailsForm.controls.organizationId.disabled).toBe(false);
        });

        it("disables the rest of the form", async () => {
          await component.ngOnInit();

          expect(disableFormFields).toHaveBeenCalled();
          expect(enableFormFields).not.toHaveBeenCalled();
        });
      });

      describe("cipher belongs to an organization", () => {
        beforeEach(() => {
          fixture.componentRef.setInput("originalCipherView", {
            ...component.originalCipherView(),
            organizationId: "org-id",
          } as CipherView);
          getInitialCipherView.mockReturnValue(component.originalCipherView());
        });

        it("enables the rest of the form", async () => {
          await component.ngOnInit();

          expect(disableFormFields).not.toHaveBeenCalled();
          expect(enableFormFields).toHaveBeenCalled();
        });
      });

      describe("setFormState behavior with null/undefined", () => {
        it("calls disableFormFields when organizationId value is null", async () => {
          component.originalCipherView().organizationId = null as any;
          getInitialCipherView.mockReturnValue(component.originalCipherView());

          await component.ngOnInit();

          expect(disableFormFields).toHaveBeenCalled();
        });

        it("calls disableFormFields when organizationId value is undefined", async () => {
          component.originalCipherView().organizationId = undefined;
          getInitialCipherView.mockReturnValue(component.originalCipherView());

          await component.ngOnInit();

          expect(disableFormFields).toHaveBeenCalled();
        });

        it("calls enableFormFields when organizationId has a string value", async () => {
          component.originalCipherView().organizationId = "org-id" as any;
          getInitialCipherView.mockReturnValue(component.originalCipherView());

          await component.ngOnInit();

          expect(enableFormFields).toHaveBeenCalled();
        });
      });
    });

    describe("when an ownership change is not allowed", () => {
      beforeEach(() => {
        component.config.organizationDataOwnershipDisabled = true; // allow personal ownership
        component.originalCipherView()!.organizationId = undefined;
      });

      it("disables organizationId when the cipher is owned by an organization", async () => {
        component.originalCipherView()!.organizationId = "orgId";

        await component.ngOnInit();

        expect(component.itemDetailsForm.controls.organizationId.disabled).toBe(true);
      });

      it("disables organizationId when personal ownership is allowed and the user has no organizations available", async () => {
        component.config.organizations = [];

        await component.ngOnInit();

        expect(component.itemDetailsForm.controls.organizationId.disabled).toBe(true);
      });
    });
  });

  describe("showArchiveBadge", () => {
    it("should set showArchiveBadge to true when cipher is archived and client is Desktop", async () => {
      component.config.organizations = [{ id: "org1" } as Organization];

      const archivedCipher = {
        name: "archived cipher",
        organizationId: null,
        folderId: null,
        collectionIds: [],
        favorite: false,
        isArchived: true,
      } as unknown as CipherView;

      fixture.componentRef.setInput("originalCipherView", archivedCipher);

      getInitialCipherView.mockReturnValueOnce(archivedCipher);
      mockPlatformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

      await component.ngOnInit();

      expect(component["showArchiveBadge"]()).toBe(true);
    });
  });

  describe("ownership options", () => {
    it("shows 'My vault' as the personal ownership option label", async () => {
      component.config.mode = "edit";
      component.config.organizationDataOwnershipDisabled = true;
      fixture.componentRef.setInput("originalCipherView", {} as CipherView);
      component.config.organizations = [{ id: "134-433-22" } as Organization];
      fixture.detectChanges();
      await fixture.whenStable();

      const select = fixture.debugElement.query(By.directive(SelectComponent));
      const firstItem = select.componentInstance.items()[0];

      expect(firstItem.value).toBeNull();
      expect(firstItem.label).toBe("My vault");
    });

    it("shows the user email as description for the personal ownership option", async () => {
      component.config.mode = "edit";
      component.config.organizationDataOwnershipDisabled = true;
      fixture.componentRef.setInput("originalCipherView", {} as CipherView);
      component.config.organizations = [{ id: "134-433-22" } as Organization];
      fixture.detectChanges();
      await fixture.whenStable();

      const select = fixture.debugElement.query(By.directive(SelectComponent));
      const firstItem = select.componentInstance.items()[0];

      expect(firstItem.description).toBe("test@example.com");
    });

    it("shows the user icon tile, tinted to the avatar color, on the personal ownership option", async () => {
      component.config.mode = "edit";
      component.config.organizationDataOwnershipDisabled = true;
      fixture.componentRef.setInput("originalCipherView", {} as CipherView);
      component.config.organizations = [{ id: "134-433-22" } as Organization];
      fixture.detectChanges();
      await fixture.whenStable();

      const select = fixture.debugElement.query(By.directive(SelectComponent));
      const firstItem = select.componentInstance.items()[0];

      expect(firstItem.iconTile).toEqual({ icon: "bwi-user", color: "#175ddc" });
    });

    // `bit-select` maps its options inside an `afterRenderEffect` that reads `iconTile` and writes
    // the mapped array. A binding that built a new tile object per render would re-trigger that
    // effect forever and hang the app, so the reference has to survive change detection.
    it("keeps each option's icon tile reference stable across renders", async () => {
      component.config.mode = "edit";
      component.config.organizationDataOwnershipDisabled = true;
      fixture.componentRef.setInput("originalCipherView", {} as CipherView);
      component.config.organizations = [
        { id: "134-433-22", productTierType: ProductTierType.Enterprise } as Organization,
      ];
      fixture.detectChanges();
      await fixture.whenStable();

      const select = fixture.debugElement.query(By.directive(SelectComponent));
      const before = select.componentInstance.items().map((item: Option<string>) => item.iconTile);

      fixture.detectChanges();
      await fixture.whenStable();

      const after = select.componentInstance.items().map((item: Option<string>) => item.iconTile);

      expect(after).toHaveLength(before.length);
      after.forEach((tile: unknown, index: number) => expect(tile).toBe(before[index]));
    });

    it.each([
      [ProductTierType.Families, "bwi-family", "teal"],
      [ProductTierType.Free, "bwi-family", "teal"],
      [ProductTierType.Enterprise, "bwi-business", "purple"],
    ])(
      "colors the organization's icon tile by product tier %s",
      async (productTierType, icon, variant) => {
        component.config.mode = "edit";
        component.config.organizationDataOwnershipDisabled = true;
        fixture.componentRef.setInput("originalCipherView", {} as CipherView);
        component.config.organizations = [{ id: "134-433-22", productTierType } as Organization];
        fixture.detectChanges();
        await fixture.whenStable();

        const select = fixture.debugElement.query(By.directive(SelectComponent));
        const orgItem = select.componentInstance
          .items()
          .find((item: { value: string | null }) => item.value === "134-433-22");

        expect(orgItem.iconTile).toEqual({ icon, variant, emphasis: "bold" });
      },
    );
  });

  describe("default item owner & collection preferences", () => {
    const org1 = { id: "org-1", name: "Family" } as Organization;
    const org2 = { id: "org-2", name: "Work" } as Organization;

    beforeEach(() => {
      getInitialCipherView.mockReturnValue(null);
      component.config = {
        mode: "add",
        organizationDataOwnershipDisabled: true,
        isAdminConsole: false,
        organizations: [org1, org2],
        collections: [
          createMockCollection(
            "col-1",
            "Shared",
            "org-1",
            false,
            true,
            CollectionTypes.SharedCollection,
          ),
          createMockCollection(
            "col-2",
            "Bills",
            "org-1",
            false,
            true,
            CollectionTypes.SharedCollection,
          ),
          createMockCollection(
            "col-ro",
            "ReadOnly",
            "org-1",
            true,
            false,
            CollectionTypes.SharedCollection,
          ),
        ],
        folders: [],
      } as CipherFormConfig;
    });

    it("applies saved default organization and collection in add mode", async () => {
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-2" as CollectionId);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org-1");
      expect(
        (component.itemDetailsForm.controls.collectionIds.value as Array<{ id: string }>).map(
          (c) => c.id,
        ),
      ).toEqual(["col-2"]);
    });

    it("prefers explicit initialValues over saved defaults", async () => {
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-2" as CollectionId);
      component.config.initialValues = {
        organizationId: "org-1" as OrganizationId,
        collectionIds: ["col-1" as CollectionId],
      };

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org-1");
      expect(
        (component.itemDetailsForm.controls.collectionIds.value as Array<{ id: string }>).map(
          (c) => c.id,
        ),
      ).toEqual(["col-1"]);
    });

    it("respects explicit null initialValues.organizationId as personal scope over saved default org", async () => {
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-2" as CollectionId);
      component.config.initialValues = {
        organizationId: null,
      };

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBeNull();
    });

    it("ignores explicit null initialValues.organizationId when personal ownership is disabled and falls back to preferred default owner", async () => {
      component.config.organizationDataOwnershipDisabled = false;
      defaultItemOrganizationId$.next("org-2" as OrganizationId);
      component.config.initialValues = {
        organizationId: null,
      };

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org-2");
    });

    it("does not overwrite a cached prefillCipher draft in add mode with saved default collection", async () => {
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-2" as CollectionId);
      const cachedDraft = {
        name: "Cached Draft",
        organizationId: "org-1",
        folderId: null,
        collectionIds: [],
        favorite: false,
      } as unknown as CipherView;
      getInitialCipherView.mockReturnValueOnce(cachedDraft);
      initializedWithCachedCipher.mockReturnValueOnce(true);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org-1");
      expect(component.itemDetailsForm.controls.collectionIds.value).toBeNull();
      expect(mockVaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
    });

    it("does not apply saved default collection when savedOrgId does not match the selected organization", async () => {
      defaultItemOrganizationId$.next("org-2" as OrganizationId);
      defaultItemCollectionId$.next("col-1" as CollectionId);
      component.config.initialValues = {
        organizationId: "org-1" as OrganizationId,
      };

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org-1");
      expect(component.itemDetailsForm.controls.collectionIds.value).toBeNull();
      expect(mockVaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
    });

    it("skips reading saved default collection when startingSelection already has a valid collection", async () => {
      let collectionReadCount = 0;
      Object.defineProperty(mockVaultSettingsService, "defaultItemCollectionId$", {
        get: () => {
          collectionReadCount++;
          return defaultItemCollectionId$;
        },
        configurable: true,
      });
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-ro" as CollectionId);
      component.config.initialValues = {
        organizationId: "org-1" as OrganizationId,
        collectionIds: ["col-1" as CollectionId],
      };

      await component.ngOnInit();

      expect(
        (component.itemDetailsForm.controls.collectionIds.value as Array<{ id: string }>).map(
          (c) => c.id,
        ),
      ).toEqual(["col-1"]);
      expect(collectionReadCount).toBe(0);
      expect(mockVaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
    });

    it("does not auto-reset stored organization before initial sync completes", async () => {
      lastSync$.next(null);
      defaultItemOrganizationId$.next("deleted-org" as OrganizationId);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBeNull();
      expect(mockVaultSettingsService.setDefaultItemOrganizationId).not.toHaveBeenCalled();
    });

    it("falls back to personal vault and resets stored org after sync when saved default organization no longer exists", async () => {
      defaultItemOrganizationId$.next("deleted-org" as OrganizationId);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBeNull();
      expect(mockVaultSettingsService.setDefaultItemOrganizationId).toHaveBeenCalledWith(
        null,
        userId,
      );
    });

    it("does not auto-reset stale saved default collection before initial sync completes", async () => {
      lastSync$.next(null);
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-ro" as CollectionId);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org-1");
      expect(component.itemDetailsForm.controls.collectionIds.value).toBeNull();
      expect(mockVaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
    });

    it("ignores and resets read-only saved default collection after sync", async () => {
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-ro" as CollectionId);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org-1");
      expect(component.itemDetailsForm.controls.collectionIds.value).toBeNull();
      expect(mockVaultSettingsService.setDefaultItemCollectionId).toHaveBeenCalledWith(
        null,
        userId,
      );
    });

    it("skips reading or resetting saved default collection when only one writable collection remains", async () => {
      component.config.collections = [
        createMockCollection(
          "col-1",
          "Shared",
          "org-1",
          false,
          true,
          CollectionTypes.SharedCollection,
        ),
        createMockCollection(
          "col-ro",
          "ReadOnly",
          "org-1",
          true,
          false,
          CollectionTypes.SharedCollection,
        ),
      ];
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-ro" as CollectionId);

      await component.ngOnInit();

      expect(
        (component.itemDetailsForm.controls.collectionIds.value as Array<{ id: string }>).map(
          (c) => c.id,
        ),
      ).toEqual(["col-1"]);
      expect(mockVaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
    });

    it("matches saved default collection by id when multiple collections share the same name", async () => {
      component.config.collections = [
        createMockCollection(
          "col-a",
          "Shared",
          "org-1",
          false,
          true,
          CollectionTypes.SharedCollection,
        ),
        createMockCollection(
          "col-b",
          "Shared",
          "org-1",
          false,
          true,
          CollectionTypes.SharedCollection,
        ),
      ];
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-b" as CollectionId);

      await component.ngOnInit();

      expect(
        (component.itemDetailsForm.controls.collectionIds.value as Array<{ id: string }>).map(
          (c) => c.id,
        ),
      ).toEqual(["col-b"]);
    });

    it("falls back to DefaultUserCollection under OrganizationDataOwnership policy when no saved collection applies", async () => {
      component.config.organizationDataOwnershipDisabled = false;
      component.config.collections = [
        createMockCollection(
          "col-shared",
          "Shared",
          "org-1",
          false,
          true,
          CollectionTypes.SharedCollection,
        ),
        createMockCollection(
          "col-default",
          "My items",
          "org-1",
          false,
          true,
          CollectionTypes.DefaultUserCollection,
        ),
      ];
      mockPolicyService.policiesByType$.mockReturnValue(
        of([{ organizationId: "org-1" } as Policy]),
      );
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next(null);

      await component.ngOnInit();

      expect(
        (component.itemDetailsForm.controls.collectionIds.value as Array<{ id: string }>).map(
          (c) => c.id,
        ),
      ).toEqual(["col-default"]);
    });

    it("prefers policy-enforcing org over saved non-policy org without clearing storage and gates DefaultUserCollection to the policy org", fakeAsync(() => {
      const alpha = { id: "org-alpha", name: "Alpha" } as Organization;
      const zebra = { id: "org-zebra", name: "Zebra" } as Organization;
      component.config.organizationDataOwnershipDisabled = false;
      component.config.organizations = [alpha, zebra];
      component.config.collections = [
        createMockCollection(
          "col-alpha-default",
          "My items",
          "org-alpha",
          false,
          true,
          CollectionTypes.DefaultUserCollection,
        ),
        createMockCollection(
          "col-alpha-shared",
          "Alpha Shared",
          "org-alpha",
          false,
          true,
          CollectionTypes.SharedCollection,
        ),
        createMockCollection(
          "col-zebra-default",
          "My items",
          "org-zebra",
          false,
          true,
          CollectionTypes.DefaultUserCollection,
        ),
        createMockCollection(
          "col-zebra-shared",
          "Zebra Shared",
          "org-zebra",
          false,
          true,
          CollectionTypes.SharedCollection,
        ),
      ];
      mockPolicyService.policiesByType$.mockReturnValue(
        of([{ organizationId: "org-zebra" } as Policy]),
      );
      defaultItemOrganizationId$.next("org-alpha" as OrganizationId);
      defaultItemCollectionId$.next("col-alpha-shared" as CollectionId);

      void component.ngOnInit();
      tick();

      expect(component.itemDetailsForm.controls.organizationId.value).toBe("org-zebra");
      expect(
        (component.itemDetailsForm.controls.collectionIds.value as Array<{ id: string }>).map(
          (c) => c.id,
        ),
      ).toEqual(["col-zebra-default"]);
      expect(mockVaultSettingsService.setDefaultItemOrganizationId).not.toHaveBeenCalled();
      expect(mockVaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();

      // Switching manually to non-policy Alpha preserves Alpha's saved collection.
      component.itemDetailsForm.controls.organizationId.setValue("org-alpha");
      tick();
      expect(
        (component.itemDetailsForm.controls.collectionIds.value as Array<{ id: string }>).map(
          (c) => c.id,
        ),
      ).toEqual(["col-alpha-shared"]);

      // Switching back to Zebra and then to Alpha with no saved collection must not auto-select
      // Alpha's DefaultUserCollection.
      defaultItemCollectionId$.next(null);
      component.itemDetailsForm.controls.organizationId.setValue("org-zebra");
      tick();
      expect(
        (component.itemDetailsForm.controls.collectionIds.value as Array<{ id: string }>).map(
          (c) => c.id,
        ),
      ).toEqual(["col-zebra-default"]);
      component.itemDetailsForm.controls.organizationId.setValue("org-alpha");
      tick();
      expect(component.itemDetailsForm.controls.collectionIds.value).toBeNull();
    }));

    it("does not apply saved defaults in edit mode", async () => {
      component.config.mode = "edit";
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-2" as CollectionId);
      const existing = {
        id: "cipher-1",
        name: "Existing",
        organizationId: null,
        folderId: null,
        collectionIds: [],
        favorite: false,
      } as CipherView;
      getInitialCipherView.mockReturnValue(existing);
      fixture.componentRef.setInput("originalCipherView", existing);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBeNull();
    });

    it("does not apply saved defaults in clone mode", async () => {
      component.config.mode = "clone";
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-2" as CollectionId);
      const existing = {
        id: "cipher-1",
        name: "Existing",
        organizationId: null,
        folderId: null,
        collectionIds: [],
        favorite: false,
      } as CipherView;
      getInitialCipherView.mockReturnValue(existing);
      fixture.componentRef.setInput("originalCipherView", existing);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBeNull();
    });

    it("does not apply saved defaults in admin console mode", async () => {
      component.config.isAdminConsole = true;
      defaultItemOrganizationId$.next("org-1" as OrganizationId);
      defaultItemCollectionId$.next("col-2" as CollectionId);

      await component.ngOnInit();

      expect(component.itemDetailsForm.controls.organizationId.value).toBeNull();
    });
  });
});
