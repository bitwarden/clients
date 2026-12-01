import { LiveAnnouncer } from "@angular/cdk/a11y";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, Subject, throwError } from "rxjs";

import { AbstractThemingService } from "@bitwarden/angular/platform/services/theming/theming.service.abstraction";
import {
  CollectionType,
  CollectionTypes,
  CollectionView,
} from "@bitwarden/common/admin-console/models/collections";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ThemeTypes } from "@bitwarden/common/platform/enums";
import { CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DialogService, ToastService } from "@bitwarden/components";
import { ImportError } from "@bitwarden/sdk-internal";

import {
  ImportDestinationKind,
  ImportDestinationOption,
  ImportDestinations,
  ImportResult,
  ImportResultError,
  ImportResultErrorKey,
} from "../../models";
import {
  DefaultImportStagingService,
  ImportDestinationServiceAbstraction,
  ImportStagingServiceAbstraction,
  ImportUpgradeServiceAbstraction,
  ItemTypeCounts,
} from "../../services";
import {
  ImportErrorDialogComponent,
  ImportSkippedItemsDialogComponent,
  ImportSuccessDialogComponent,
} from "../dialog";
import {
  DialogImportOutcomePresenter,
  ImportConfirmationDialogComponent,
  ImportOutcomePresenter,
} from "../import-confirmation";
import { OnePasswordSsoBrowser } from "../onepassword/onepassword-sso-browser";

import { ImportDestinationComponent } from "./import-destination.component";

// `isImportError` is a WASM call; tell SDK errors apart by name instead.
jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isImportError: (error: unknown) => error instanceof Error && error.name === "ImportError",
}));

function importError(variant: ImportError["variant"]): ImportError {
  return Object.assign(new Error(variant), { name: "ImportError" as const, variant });
}

const POLICY_URL = "https://bitwarden.com/help/policies/#manage-item-types";

function folder(id: string, orgId: string, name: string, type: CollectionType = 0): CollectionView {
  const view = new CollectionView({
    id: id as CollectionId,
    organizationId: orgId as OrganizationId,
    name,
  });
  view.manage = true;
  view.type = type;
  return view;
}

const myVault: ImportDestinationOption = {
  id: "myVault",
  kind: ImportDestinationKind.MyVault,
  sharedFolders: [],
  restrictions: [],
  removedTypes: [],
};

function organization(
  id: string,
  name: string,
  extra: Partial<ImportDestinationOption> = {},
): ImportDestinationOption {
  return {
    id: `organization:${id}`,
    kind: ImportDestinationKind.Organization,
    organizationId: id as OrganizationId,
    organizationName: name,
    productTierType: ProductTierType.Teams,
    sharedFolders: [],
    restrictions: [],
    removedTypes: [],
    ...extra,
  };
}

function myItems(orgId: string, name: string): ImportDestinationOption {
  return {
    id: `myItems:${orgId}`,
    kind: ImportDestinationKind.MyItems,
    organizationId: orgId as OrganizationId,
    organizationName: name,
    defaultCollection: folder(
      `my-${orgId}`,
      orgId,
      "me@example.com",
      CollectionTypes.DefaultUserCollection,
    ),
    sharedFolders: [],
    restrictions: [],
    removedTypes: [],
  };
}

function cipher(type: CipherType = CipherType.Login): CipherView {
  const view = new CipherView();
  view.type = type;
  view.name = "Example";
  return view;
}

describe("ImportDestinationComponent", () => {
  let fixture: ComponentFixture<ImportDestinationComponent>;
  const userId = "user-1" as UserId;
  let activeAccount$: BehaviorSubject<Account | null>;
  let destinations$: BehaviorSubject<ImportDestinations>;
  let destinationService: MockProxy<ImportDestinationServiceAbstraction>;
  let stagingService: DefaultImportStagingService;
  let importService: MockProxy<ImportUpgradeServiceAbstraction>;
  let dialogService: MockProxy<DialogService>;
  let toastService: MockProxy<ToastService>;
  let syncService: MockProxy<SyncService>;
  let logService: MockProxy<LogService>;
  let liveAnnouncer: MockProxy<LiveAnnouncer>;

  const component = () => fixture.componentInstance as any;
  const byId = (id: string) => fixture.debugElement.query(By.css(`#${id}`));
  const cards = () => fixture.debugElement.queryAll(By.css("bit-form-control-card"));
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? "";

  const stageParsed = (types: CipherType[] = [CipherType.Login]) => {
    const result = new ImportResult();
    result.success = true;
    result.ciphers = types.map(cipher);
    stagingService.stage({ kind: "parsed", importType: "dashlane", result });
    return result;
  };

  const setup = async (
    options: {
      destinationsSource?: ImportDestinationServiceAbstraction["destinations$"];
      // Set before the first render, as a parent binding would.
      inputs?: Record<string, unknown>;
    } = {},
  ) => {
    destinationService = Object.assign(mock<ImportDestinationServiceAbstraction>(), {
      destinations$: options.destinationsSource ?? destinations$.asObservable(),
    });
    destinationService.hasUnassignedItems.mockResolvedValue(false);

    await TestBed.configureTestingModule({
      imports: [ImportDestinationComponent],
      providers: [
        { provide: ImportDestinationServiceAbstraction, useValue: destinationService },
        { provide: ImportStagingServiceAbstraction, useValue: stagingService },
        { provide: ImportUpgradeServiceAbstraction, useValue: importService },
        { provide: DialogService, useValue: dialogService },
        { provide: ImportOutcomePresenter, useClass: DialogImportOutcomePresenter },
        { provide: AccountService, useValue: { activeAccount$ } },
        { provide: ToastService, useValue: toastService },
        { provide: SyncService, useValue: syncService },
        { provide: LogService, useValue: logService },
        { provide: LiveAnnouncer, useValue: liveAnnouncer },
        { provide: AbstractThemingService, useValue: { theme$: of(ThemeTypes.Light) } },
        {
          provide: I18nService,
          useValue: mock<I18nService>({
            t: (key: string, ...p: unknown[]) => (p.length ? `${key}:${p.join(",")}` : key),
          }),
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ImportDestinationComponent);
    for (const [name, value] of Object.entries(options.inputs ?? {})) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(() => {
    activeAccount$ = new BehaviorSubject<Account | null>({ id: userId } as unknown as Account);
    destinations$ = new BehaviorSubject<ImportDestinations>({
      options: [myVault, organization("a", "Acme Co")],
      hasStep: true,
    });
    stagingService = new DefaultImportStagingService();
    importService = mock<ImportUpgradeServiceAbstraction>();
    importService.importImportResult.mockImplementation((result) => Promise.resolve(result));
    dialogService = mock<DialogService>();
    dialogService.openSimpleDialog.mockResolvedValue(true);
    dialogService.open.mockReturnValue({ closed: of(undefined) } as any);
    toastService = mock<ToastService>();
    syncService = mock<SyncService>();
    syncService.fullSync.mockResolvedValue(true);
    logService = mock<LogService>();
    liveAnnouncer = mock<LiveAnnouncer>();
  });

  describe("in the admin console", () => {
    const checkboxId = "import-destination_input_move-to-shared-folder";
    const selectId = "import-destination_select_shared-folder";
    const adminOrg = (extra: Partial<ImportDestinationOption> = {}) =>
      organization("a", "Acme Co", {
        lockedToOrganization: true,
        allowsUnassignedItems: true,
        ...extra,
      });
    const offerOnly = (option: ImportDestinationOption) =>
      destinations$.next({ options: [option], hasStep: true });

    it("says the items go into the organization", async () => {
      offerOnly(adminOrg());

      await setup();

      expect(text()).toContain("importIntoOrganization:Acme Co");
      expect(text()).not.toContain("importDestinationDescription");
    });

    it("always offers moving the items into a shared folder, even with none to pick", async () => {
      offerOnly(adminOrg());

      await setup();

      expect(byId(checkboxId)).not.toBeNull();
    });

    it("words the checkbox without the organization's name", async () => {
      offerOnly(adminOrg());

      await setup();

      expect(text()).toContain("importMoveAllItemsIntoSharedFolder");
      expect(text()).not.toContain("importMoveAllItemsIntoSharedFolderA");
      expect(text()).not.toContain("Acme Co shared folder");
    });

    it("shows the shared folder dropdown once the box is checked, and requires a folder", async () => {
      offerOnly(adminOrg());
      stageParsed();
      await setup();
      component().moveToSharedFolderControl.setValue(true);
      fixture.detectChanges();

      expect(byId(selectId)).not.toBeNull();

      await component().submit();
      fixture.detectChanges();

      expect(importService.importImportResult).not.toHaveBeenCalled();
      expect(component().sharedFolderControl.touched).toBe(true);
    });

    it("offers the folders the admin can pick when there are some", async () => {
      offerOnly(adminOrg({ sharedFolders: [folder("f1", "a", "Alpha")] }));

      await setup();
      component().moveToSharedFolderControl.setValue(true);
      fixture.detectChanges();

      expect(byId(checkboxId)).not.toBeNull();
      expect(byId(selectId)).not.toBeNull();
    });

    describe("when the option starts with a shared folder picked (the ownership policy)", () => {
      const mine = folder("mine", "a", "me@example.com", CollectionTypes.DefaultUserCollection);
      const theirs = folder(
        "theirs",
        "a",
        "them@example.com",
        CollectionTypes.DefaultUserCollection,
      );
      const alpha = folder("f1", "a", "Alpha");
      const withDefault = () =>
        offerOnly(adminOrg({ sharedFolders: [alpha, mine, theirs], defaultSharedFolder: mine }));

      it("starts with the box checked and that folder picked", async () => {
        withDefault();

        await setup();

        expect(component().moveToSharedFolderControl.value).toBe(true);
        expect(component().sharedFolderControl.value).toBe(mine);
        expect(byId(selectId)).not.toBeNull();
      });

      it("imports into it without asking about sharing, since nothing is shared", async () => {
        withDefault();
        stageParsed();
        await setup();

        await component().submit();

        expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
        expect(importService.importImportResult).toHaveBeenCalledWith(
          expect.anything(),
          "a",
          mine,
          true,
        );
      });

      it("still asks about sharing when the user picks another folder", async () => {
        withDefault();
        stageParsed();
        await setup();
        component().sharedFolderControl.setValue(alpha);

        await component().submit();

        expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
        expect(importService.importImportResult).toHaveBeenCalledWith(
          expect.anything(),
          "a",
          alpha,
          true,
        );
      });

      it("still asks about sharing for another member's My items collection", async () => {
        withDefault();
        stageParsed();
        await setup();
        component().sharedFolderControl.setValue(theirs);

        await component().submit();

        expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
      });

      it("asks about sharing when the box is unchecked, so there is no target", async () => {
        withDefault();
        stageParsed();
        await setup();
        component().moveToSharedFolderControl.setValue(false);
        fixture.detectChanges();

        await component().submit();

        expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
      });
    });

    it("starts with nothing picked when the option has no default folder", async () => {
      offerOnly(adminOrg({ sharedFolders: [folder("f1", "a", "Alpha")] }));

      await setup();

      expect(component().moveToSharedFolderControl.value).toBe(false);
      expect(component().sharedFolderControl.value).toBeNull();
    });

    it("takes no starting point from the URL, as the legacy admin console didn't", async () => {
      const alpha = folder("f1", "a", "Alpha");
      offerOnly(adminOrg({ sharedFolders: [alpha] }));

      await setup({
        inputs: { defaultOrganizationId: "a", defaultCollectionId: "f1" },
      });

      expect(component().destinationControl.value).toBe("organization:a");
      expect(component().moveToSharedFolderControl.value).toBe(false);
      expect(component().sharedFolderControl.value).toBeNull();
    });

    it("leaves the personal import's wording and checkbox rule alone", async () => {
      destinations$.next({
        options: [myVault, organization("n", "No folders"), organization("a", "Acme Co")],
        hasStep: true,
      });
      await setup();

      component().destinationControl.setValue("organization:n");
      fixture.detectChanges();

      expect(text()).toContain("importDestinationDescription");
      expect(text()).not.toContain("importIntoOrganization");
      expect(byId(checkboxId)).toBeNull();
    });
  });

  describe("the vault the import was started from", () => {
    const alpha = folder("f1", "a", "Alpha");
    const beta = folder("f2", "a", "Beta");
    const acme = (extra: Partial<ImportDestinationOption> = {}) =>
      organization("a", "Acme Co", { sharedFolders: [alpha, beta], ...extra });
    const offer = (...options: ImportDestinationOption[]) =>
      destinations$.next({ options, hasStep: true });
    const select = () => byId("import-destination_select_shared-folder");
    const scope = (organizationId?: string, collectionId?: string) => ({
      defaultOrganizationId: organizationId,
      defaultCollectionId: collectionId,
    });

    it("starts on the first card when nothing says otherwise", async () => {
      offer(myVault, acme());

      await setup();

      expect(component().destinationControl.value).toBe("myVault");
    });

    it("starts on the organization's card", async () => {
      offer(myVault, organization("b", "Beta Co"), acme());

      await setup({ inputs: scope("a") });

      expect(component().destinationControl.value).toBe("organization:a");
      expect(component().moveToSharedFolderControl.value).toBe(false);
    });

    it("starts on the organization's My items card when the collection is its My items collection", async () => {
      offer(myItems("b", "Beta Co"), myItems("a", "Acme Co"), acme());

      await setup({ inputs: scope("a", "my-a") });

      expect(component().destinationControl.value).toBe("myItems:a");
    });

    it("starts on the organization's My items card when the scope names no collection, as under the policy the legacy import did", async () => {
      offer(myItems("b", "Beta Co"), myItems("a", "Acme Co"), acme());

      await setup({ inputs: scope("a") });

      expect(component().destinationControl.value).toBe("myItems:a");
    });

    it("starts on the organization's card when the scope names no collection and there is no My items card", async () => {
      offer(myVault, acme());

      await setup({ inputs: scope("a") });

      expect(component().destinationControl.value).toBe("organization:a");
    });

    it("starts on the organization's card, with the shared folder picked, when the collection is one it offers", async () => {
      offer(myVault, acme());

      await setup({ inputs: scope("a", "f2") });

      expect(component().destinationControl.value).toBe("organization:a");
      expect(component().moveToSharedFolderControl.value).toBe(true);
      expect(component().sharedFolderControl.value).toBe(beta);
      expect(select()).not.toBeNull();
    });

    it("starts on the organization's card alone when the collection is not one the user can pick", async () => {
      offer(myVault, acme());

      await setup({ inputs: scope("a", "not-offered") });

      expect(component().destinationControl.value).toBe("organization:a");
      expect(component().moveToSharedFolderControl.value).toBe(false);
      expect(component().sharedFolderControl.value).toBeNull();
    });

    it("starts on My items when the collection is not one the user can pick and the policy gives a My items card, as in legacy", async () => {
      offer(myItems("a", "Acme Co"), acme());

      await setup({ inputs: scope("a", "not-offered") });

      expect(component().destinationControl.value).toBe("myItems:a");
      expect(component().moveToSharedFolderControl.value).toBe(false);
    });

    it("starts on the organization's card alone for its My items collection when there is no My items card", async () => {
      offer(myVault, acme());

      await setup({ inputs: scope("a", "my-a") });

      expect(component().destinationControl.value).toBe("organization:a");
      expect(component().moveToSharedFolderControl.value).toBe(false);
    });

    it("keeps the first card when the organization is not offered", async () => {
      offer(myVault, acme());

      await setup({ inputs: scope("z", "f1") });

      expect(component().destinationControl.value).toBe("myVault");
    });

    it("ignores a collection given without its organization", async () => {
      offer(myVault, acme());

      await setup({ inputs: scope(undefined, "f1") });

      expect(component().destinationControl.value).toBe("myVault");
      expect(component().moveToSharedFolderControl.value).toBe(false);
    });

    it("does not override a choice the user made when the cards are emitted again", async () => {
      offer(myVault, organization("b", "Beta Co"), acme());
      await setup({ inputs: scope("a", "f1") });
      expect(component().destinationControl.value).toBe("organization:a");
      component().destinationControl.setValue("organization:b");
      fixture.detectChanges();

      offer(myVault, organization("b", "Beta Co"), acme());
      fixture.detectChanges();

      expect(component().destinationControl.value).toBe("organization:b");
      expect(component().moveToSharedFolderControl.value).toBe(false);
    });
  });

  describe("rendering", () => {
    it("shows a spinner and no cards while the destinations load", async () => {
      await setup({ destinationsSource: new Subject<ImportDestinations>().asObservable() });

      expect(fixture.debugElement.query(By.css("bit-spinner"))).not.toBeNull();
      expect(cards()).toHaveLength(0);
      expect(
        byId("import-destination_button_import").nativeElement.getAttribute("aria-disabled"),
      ).toBe("true");
    });

    it("shows a danger callout, a toast and a disabled Import when the lookup fails, logging only the error name", async () => {
      await setup({
        destinationsSource: throwError(() => new RangeError("failed for Acme Co")),
      });

      expect(text()).toContain("errorOccurred");
      expect(cards()).toHaveLength(0);
      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "errorOccurred" }),
      );
      expect(logService.error).toHaveBeenCalledWith(
        "Error loading import destinations:",
        "RangeError",
      );
      expect(
        byId("import-destination_button_import").nativeElement.getAttribute("aria-disabled"),
      ).toBe("true");
    });

    it("renders one card per option, with label and hint, and selects the first", async () => {
      await setup();

      expect(cards()).toHaveLength(2);
      expect(cards()[0].nativeElement.textContent).toContain("myVault");
      expect(cards()[0].nativeElement.textContent).toContain("importVisibleOnlyToYou");
      expect(cards()[1].nativeElement.textContent).toContain("Acme Co");
      expect(cards()[1].nativeElement.textContent).toContain("importOrganizationVault");
      expect(component().destinationControl.value).toBe("myVault");
    });

    it("uses vault wording when no My items card is offered", async () => {
      await setup();

      expect(text()).toContain("selectAVaultTitle");
      expect(text()).toContain("importDestinationDescription");
    });

    it("uses location wording and names the owning org on a My items card", async () => {
      destinations$.next({
        options: [myItems("a", "Acme Co"), organization("a", "Acme Co")],
        hasStep: true,
      });
      await setup();

      expect(text()).toContain("selectALocationTitle");
      expect(cards()[0].nativeElement.textContent).toContain("importMyItemsOption");
      expect(cards()[0].nativeElement.textContent).toContain("importMyItemsOwnedBy:Acme Co");
      expect(component().destinationControl.value).toBe("myItems:a");
    });

    it("lists a My items card before each org's card, and selects the first", async () => {
      destinations$.next({
        options: [
          myItems("a", "Acme Co"),
          organization("a", "Acme Co"),
          myItems("b", "Org B"),
          organization("b", "Org B"),
        ],
        hasStep: true,
      });
      await setup();

      expect(
        cards().map((c) => c.nativeElement.textContent.includes("importMyItemsOption")),
      ).toEqual([true, false, true, false]);
      expect(component().destinationControl.value).toBe("myItems:a");
    });

    it("names its own org on each My items card", async () => {
      destinations$.next({
        options: [
          myItems("a", "Acme Co"),
          organization("a", "Acme Co"),
          myItems("b", "Org B"),
          organization("b", "Org B"),
        ],
        hasStep: true,
      });
      await setup();

      const myItemsCards = cards().filter((c) =>
        c.nativeElement.textContent.includes("importMyItemsOption"),
      );
      expect(myItemsCards).toHaveLength(2);
      expect(myItemsCards[0].nativeElement.textContent).toContain("importMyItemsOwnedBy:Acme Co");
      expect(myItemsCards[1].nativeElement.textContent).toContain("importMyItemsOwnedBy:Org B");
    });

    it.each([
      [ProductTierType.Free, "bwi-family"],
      [ProductTierType.Families, "bwi-family"],
      [ProductTierType.Teams, "bwi-business"],
      [ProductTierType.Enterprise, "bwi-business"],
      [ProductTierType.TeamsStarter, "bwi-business"],
    ])("shows the right icon for product tier %s", async (tier, icon) => {
      destinations$.next({
        options: [myVault, organization("a", "Acme Co", { productTierType: tier })],
        hasStep: true,
      });
      await setup();

      expect(component().cards()[1].icon).toBe(icon);
      expect(component().cards()[0].icon).toBe("bwi-user");
    });

    it.each([
      [ProductTierType.Free, "importSharedWithOnePerson"],
      [ProductTierType.Families, "importFamilyVault"],
      [ProductTierType.Teams, "importOrganizationVault"],
      [ProductTierType.Enterprise, "importOrganizationVault"],
      [ProductTierType.TeamsStarter, "importOrganizationVault"],
      [undefined, "importOrganizationVault"],
    ])("shows the right subtitle for product tier %s", async (tier, hint) => {
      destinations$.next({
        options: [myVault, organization("a", "Acme Co", { productTierType: tier })],
        hasStep: true,
      });
      await setup();

      expect(component().cards()[1].hint).toBe(hint);
    });

    it("shows a callout, with a policy help link, naming the org and the types it removes", async () => {
      destinations$.next({
        options: [
          myVault,
          organization("a", "Acme Co", {
            restrictions: [
              {
                organizationName: "Acme Co",
                types: [CipherType.Card, CipherType.Passport],
              },
            ],
          }),
        ],
        hasStep: true,
      });
      await setup();
      expect(fixture.debugElement.query(By.css("bit-callout"))).toBeNull();

      component().destinationControl.setValue("organization:a");
      fixture.detectChanges();

      const callout = fixture.debugElement.query(By.css("bit-callout"));
      expect(callout.nativeElement.textContent).toContain(
        "importItemTypesRestricted:Acme Co,importRestrictedTypeCard and importRestrictedTypePassport",
      );
      const link = callout.query(By.css("a")).nativeElement as HTMLAnchorElement;
      expect(link.getAttribute("href")).toBe(POLICY_URL);
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noreferrer");
    });

    it("shows one callout per restricting org on My vault", async () => {
      destinations$.next({
        options: [
          {
            ...myVault,
            restrictions: [
              { organizationName: "Acme Co", types: [CipherType.Card] },
              { organizationName: "Org B", types: [CipherType.Passport] },
            ],
          },
          organization("a", "Acme Co"),
        ],
        hasStep: true,
      });
      await setup();

      expect(fixture.debugElement.queryAll(By.css("bit-callout"))).toHaveLength(2);
    });

    it("labels Import with the count of items that will import", async () => {
      stageParsed([CipherType.Login, CipherType.Login, CipherType.SecureNote]);
      await setup();

      expect(byId("import-destination_button_import").nativeElement.textContent).toContain(
        "importItemsCount:3",
      );
    });

    it("uses the singular label for one item", async () => {
      stageParsed();
      await setup();

      expect(component().importLabel()).toBe("importItemsSingular");
    });

    describe("when the destinations restrict different types", () => {
      const cardsRestrictedBy = (name: string) => [
        { organizationName: name, types: [CipherType.Card] },
      ];

      beforeEach(() => {
        destinations$.next({
          options: [
            {
              ...myVault,
              restrictions: cardsRestrictedBy("Acme Co"),
              removedTypes: [CipherType.Card],
            },
            organization("a", "Acme Co", {
              restrictions: cardsRestrictedBy("Acme Co"),
              removedTypes: [CipherType.Card],
            }),
            organization("b", "Beta Co"),
            myItems("c", "Gamma Co"),
          ],
          hasStep: true,
        });
        stageParsed([CipherType.Login, CipherType.Login, CipherType.Card, CipherType.Card]);
      });

      const select = (id: string) => {
        component().destinationControl.setValue(id);
        fixture.detectChanges();
      };

      it("shows the callout, and drops the restricted type from the count, on My vault", async () => {
        await setup();

        expect(fixture.debugElement.queryAll(By.css("bit-callout"))).toHaveLength(1);
        expect(component().importLabel()).toBe("importItemsCount:2");
      });

      it("counts from the types the import drops, even when no callout names the org removing them", async () => {
        // An org whose policy applies but is not listed, such as one the user has not been confirmed in.
        destinations$.next({
          options: [{ ...myVault, restrictions: [], removedTypes: [CipherType.Card] }],
          hasStep: true,
        });
        await setup();

        expect(fixture.debugElement.queryAll(By.css("bit-callout"))).toHaveLength(0);
        expect(component().importLabel()).toBe("importItemsCount:2");
      });

      it("shows the callout on the organization that restricts the type", async () => {
        await setup();
        select("organization:a");

        expect(fixture.debugElement.queryAll(By.css("bit-callout"))).toHaveLength(1);
        expect(component().importLabel()).toBe("importItemsCount:2");
      });

      it("hides the callout, and keeps the type in the count, on an organization that allows it", async () => {
        await setup();
        select("organization:b");

        expect(fixture.debugElement.queryAll(By.css("bit-callout"))).toHaveLength(0);
        expect(component().importLabel()).toBe("importItemsCount:4");
      });

      it("follows the owning organization on a My items card", async () => {
        await setup();
        select("myItems:c");

        expect(fixture.debugElement.queryAll(By.css("bit-callout"))).toHaveLength(0);
        expect(component().importLabel()).toBe("importItemsCount:4");
      });

      it("changes the callout and the count as soon as the selection changes", async () => {
        await setup();
        expect(fixture.debugElement.queryAll(By.css("bit-callout"))).toHaveLength(1);

        select("organization:b");
        expect(fixture.debugElement.queryAll(By.css("bit-callout"))).toHaveLength(0);

        select("myVault");
        expect(fixture.debugElement.queryAll(By.css("bit-callout"))).toHaveLength(1);
        expect(component().importLabel()).toBe("importItemsCount:2");
      });
    });

    it("shows plain Import when nothing is staged", async () => {
      await setup();

      expect(component().importLabel()).toBe("importVerb");
    });

    it("shows plain Import for an SDK import, which has no count", async () => {
      stagingService.stage({
        kind: "sdk",
        format: "keepasskdbx",
        file: new Uint8Array([1]),
        credentials: { kind: "password", password: "pw" },
      });
      await setup();

      expect(component().importLabel()).toBe("importVerb");
    });
  });

  describe("shared folder", () => {
    const withFolders = organization("a", "Zeta Co", {
      sharedFolders: [folder("f1", "a", "Alpha"), folder("f2", "a", "Beta")],
    });
    const vowel = organization("e", "Eng Co", { sharedFolders: [folder("f3", "e", "Gamma")] });

    beforeEach(() => {
      destinations$.next({
        options: [myVault, withFolders, vowel, organization("n", "No folders")],
        hasStep: true,
      });
    });

    const checkbox = () => byId("import-destination_input_move-to-shared-folder");
    const select = () => byId("import-destination_select_shared-folder");

    it("is hidden for My vault", async () => {
      await setup();

      expect(checkbox()).toBeNull();
    });

    it("is hidden for My items", async () => {
      destinations$.next({
        options: [myItems("a", "Acme Co"), withFolders],
        hasStep: true,
      });
      await setup();

      expect(component().destinationControl.value).toBe("myItems:a");
      expect(checkbox()).toBeNull();
    });

    it("is hidden for an org where the user manages no shared folder", async () => {
      await setup();

      component().destinationControl.setValue("organization:n");
      fixture.detectChanges();

      expect(checkbox()).toBeNull();
    });

    it("shows an unchecked checkbox, and no dropdown, for an org with shared folders", async () => {
      await setup();

      component().destinationControl.setValue("organization:a");
      fixture.detectChanges();

      expect(checkbox()).not.toBeNull();
      expect(component().moveToSharedFolderControl.value).toBe(false);
      expect(select()).toBeNull();
    });

    it("marks a default collection with the user icon and any other with the shared folder icon", async () => {
      await setup();

      expect(
        component().folderIcon(folder("d", "a", "Mine", CollectionTypes.DefaultUserCollection)),
      ).toBe("bwi-user");
      expect(component().folderIcon(folder("s", "a", "Eng"))).toBe("bwi-shared-folder");
    });

    it("has no bottom margin of its own, so the gap to the dropdown is the stack's alone", async () => {
      await setup();
      component().destinationControl.setValue("organization:a");
      component().moveToSharedFolderControl.setValue(true);
      fixture.detectChanges();

      const control = fixture.debugElement.query(
        By.css("bit-form-control:has(input[bitCheckbox])"),
      );

      expect(control.nativeElement.classList.contains("tw-mb-4")).toBe(false);
      expect(select()).not.toBeNull();
    });

    it("words the label with 'a' or 'an' by the org name's first letter", async () => {
      await setup();

      component().destinationControl.setValue("organization:a");
      fixture.detectChanges();
      expect(text()).toContain("importMoveAllItemsIntoSharedFolderA:Zeta Co");

      component().destinationControl.setValue("organization:e");
      fixture.detectChanges();
      expect(text()).toContain("importMoveAllItemsIntoSharedFolderAn:Eng Co");
    });

    it("shows the required dropdown only while the box is checked", async () => {
      await setup();
      component().destinationControl.setValue("organization:a");
      fixture.detectChanges();

      component().moveToSharedFolderControl.setValue(true);
      fixture.detectChanges();
      expect(select()).not.toBeNull();
      expect(component().sharedFolderControl.enabled).toBe(true);

      component().moveToSharedFolderControl.setValue(false);
      fixture.detectChanges();
      expect(select()).toBeNull();
      expect(component().sharedFolderControl.disabled).toBe(true);
    });

    it("clears the box and the chosen folder when the destination changes, even back to the same org", async () => {
      await setup();
      component().destinationControl.setValue("organization:a");
      component().moveToSharedFolderControl.setValue(true);
      component().sharedFolderControl.setValue(withFolders.sharedFolders[0]);
      fixture.detectChanges();

      component().destinationControl.setValue("myVault");
      fixture.detectChanges();
      component().destinationControl.setValue("organization:a");
      fixture.detectChanges();

      expect(component().moveToSharedFolderControl.value).toBe(false);
      expect(component().sharedFolderControl.value).toBeNull();
    });
  });

  describe("Import", () => {
    const importButton = () => byId("import-destination_button_import").nativeElement;
    const submit = () => component().submit() as Promise<void>;

    it("imports a copy to My vault with no org or target, skips the sharing dialog, then syncs, reports and continues", async () => {
      const staged = stageParsed();
      await setup();
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await submit();

      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
      expect(importService.importImportResult).toHaveBeenCalledTimes(1);
      const [sent, org, target, canAccess] = importService.importImportResult.mock.calls[0];
      expect(sent).not.toBe(staged);
      expect(sent).toEqual(staged);
      expect([org, target, canAccess]).toEqual([undefined, undefined, false]);
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
      expect(dialogService.open).toHaveBeenCalled();
      expect(stagingService.current()).toBeUndefined();
      expect(continueSpy).toHaveBeenCalledTimes(1);
    });

    it("credits the result to the account active when Import was pressed, even if the account changes while it runs", async () => {
      stageParsed();
      await setup();
      const present = jest.spyOn(DialogImportOutcomePresenter.prototype, "present");
      importService.importImportResult.mockImplementation((result) => {
        activeAccount$.next({ id: "user-2" } as unknown as Account);
        return Promise.resolve(result);
      });

      await submit();

      expect(present).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ userId: "user-1" }),
      );
    });

    it("shows the progress in place of the cards while importing, and the cards again if the import fails", async () => {
      stageParsed();
      await setup();
      let finish!: (error: Error) => void;
      importService.importImportResult.mockReturnValue(
        new Promise((_resolve, reject) => (finish = reject)),
      );

      const pending = submit();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css("importer-progress"))).not.toBeNull();
      expect(cards()).toHaveLength(0);

      finish(new Error("boom"));
      await pending;
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css("importer-progress"))).toBeNull();
      expect(cards().length).toBeGreaterThan(0);
    });

    it("disables Import once the items are imported, so a click on a screen that stays can't do nothing", async () => {
      stageParsed();
      await setup();
      await submit();
      fixture.detectChanges();

      expect(component().importDisabled()).toBe(true);
      expect(importButton().getAttribute("aria-disabled")).toBe("true");
    });

    describe("into a leftover My items collection of a personal import's org, as in legacy", () => {
      const mine = folder("mine", "a", "me@example.com", CollectionTypes.DefaultUserCollection);
      const shared = folder("f1", "a", "Alpha");

      const pick = async (target: CollectionView) => {
        destinations$.next({
          options: [organization("a", "Acme Co", { sharedFolders: [mine, shared] })],
          hasStep: true,
        });
        stageParsed();
        await setup();
        component().destinationControl.setValue("organization:a");
        component().moveToSharedFolderControl.setValue(true);
        component().sharedFolderControl.setValue(target);
        await submit();
      };

      it("skips the sharing dialog", async () => {
        await pick(mine);

        expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
        expect(importService.importImportResult).toHaveBeenCalledWith(
          expect.anything(),
          "a",
          mine,
          false,
        );
      });

      it("still asks about sharing for a regular shared folder", async () => {
        await pick(shared);

        expect(dialogService.openSimpleDialog).toHaveBeenCalledTimes(1);
      });
    });

    it("asks to confirm sharing for an org, and stays put with selections intact on Cancel", async () => {
      stageParsed();
      await setup();
      component().destinationControl.setValue("organization:a");
      fixture.detectChanges();
      dialogService.openSimpleDialog.mockResolvedValue(false);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await submit();

      expect(dialogService.openSimpleDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "warning",
          title: { key: "importToOrganization", placeholders: ["Acme Co"] },
          content: { key: "importDataMayBeShared" },
          acceptButtonText: { key: "continue" },
          cancelButtonText: { key: "cancel" },
        }),
      );
      expect(importService.importImportResult).not.toHaveBeenCalled();
      expect(stagingService.current()).toBeDefined();
      expect(component().destinationControl.value).toBe("organization:a");
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("keeps the destination, the checked box and the chosen folder when sharing is declined", async () => {
      const alpha = folder("f1", "a", "Alpha");
      destinations$.next({
        options: [myVault, organization("a", "Acme Co", { sharedFolders: [alpha] })],
        hasStep: true,
      });
      stageParsed();
      await setup();
      component().destinationControl.setValue("organization:a");
      component().moveToSharedFolderControl.setValue(true);
      component().sharedFolderControl.setValue(alpha);
      fixture.detectChanges();
      dialogService.openSimpleDialog.mockResolvedValue(false);
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await submit();

      expect(dialogService.openSimpleDialog).toHaveBeenCalled();
      expect(component().destinationControl.value).toBe("organization:a");
      expect(component().moveToSharedFolderControl.value).toBe(true);
      expect(component().sharedFolderControl.value).toBe(alpha);
      expect(importService.importImportResult).not.toHaveBeenCalled();
      expect(stagingService.current()).toBeDefined();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("imports into the org, with no target, once sharing is confirmed", async () => {
      stageParsed();
      await setup();
      component().destinationControl.setValue("organization:a");
      fixture.detectChanges();

      await submit();

      const [, org, target] = importService.importImportResult.mock.calls[0];
      expect(org).toBe("a");
      expect(target).toBeUndefined();
    });

    it("imports into My items with the org and its default collection, with no sharing dialog", async () => {
      const items = myItems("a", "Acme Co");
      destinations$.next({
        options: [items, organization("a", "Acme Co")],
        hasStep: true,
      });
      stageParsed();
      await setup();

      await submit();

      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
      const [, org, target] = importService.importImportResult.mock.calls[0];
      expect(org).toBe("a");
      expect(target).toBe(items.defaultCollection);
    });

    it("requires a shared folder once the box is checked, with an inline error", async () => {
      destinations$.next({
        options: [
          myVault,
          organization("a", "Acme Co", { sharedFolders: [folder("f1", "a", "Alpha")] }),
        ],
        hasStep: true,
      });
      stageParsed();
      await setup();
      component().destinationControl.setValue("organization:a");
      component().moveToSharedFolderControl.setValue(true);
      fixture.detectChanges();

      await submit();

      expect(importService.importImportResult).not.toHaveBeenCalled();
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
      expect(component().sharedFolderControl.touched).toBe(true);
      expect(component().sharedFolderControl.errors).toEqual({
        sharedFolderRequired: { message: "importSharedFolderRequired" },
        required: true,
      });
    });

    it("imports into the chosen shared folder, and skips the unassigned-items check", async () => {
      const alpha = folder("f1", "a", "Alpha");
      destinations$.next({
        options: [myVault, organization("a", "Acme Co", { sharedFolders: [alpha] })],
        hasStep: true,
      });
      stageParsed();
      await setup();
      destinationService.hasUnassignedItems.mockResolvedValue(true);
      component().destinationControl.setValue("organization:a");
      component().moveToSharedFolderControl.setValue(true);
      component().sharedFolderControl.setValue(alpha);
      fixture.detectChanges();

      await submit();

      expect(destinationService.hasUnassignedItems).not.toHaveBeenCalled();
      const [, org, target] = importService.importImportResult.mock.calls[0];
      expect(org).toBe("a");
      expect(target).toBe(alpha);
    });

    describe("shared folder errors", () => {
      const checkboxId = "import-destination_input_move-to-shared-folder";
      const selectId = "import-destination_select_shared-folder";
      const requiredError = { sharedFolderRequired: { message: "importSharedFolderRequired" } };
      const withSharedFolder = () =>
        destinations$.next({
          options: [
            myVault,
            organization("a", "Acme Co", { sharedFolders: [folder("f1", "a", "Alpha")] }),
            organization("b", "Beta Co", { sharedFolders: [folder("f2", "b", "Beta folder")] }),
          ],
          hasStep: true,
        });
      const selectOrganization = (id = "organization:a") => {
        component().destinationControl.setValue(id);
        fixture.detectChanges();
      };
      const inlineErrorText = () =>
        (fixture.nativeElement as HTMLElement).textContent?.includes("importSharedFolderRequired");

      beforeEach(() => withSharedFolder());

      it("shows an inline error under the unchecked checkbox when items would be unassigned", async () => {
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(true);
        selectOrganization();

        await submit();
        fixture.detectChanges();

        expect(component().moveToSharedFolderControl.errors).toEqual(requiredError);
        expect(component().moveToSharedFolderControl.touched).toBe(true);
        expect(inlineErrorText()).toBe(true);
        expect(toastService.showToast).not.toHaveBeenCalled();
        expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
        expect(importService.importImportResult).not.toHaveBeenCalled();
        expect(stagingService.current()).toBeDefined();
      });

      it("announces the checkbox error, which has no live region of its own", async () => {
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(true);
        selectOrganization();

        await submit();

        expect(liveAnnouncer.announce).toHaveBeenCalledWith(
          "importSharedFolderRequired",
          "assertive",
        );
      });

      it("keeps the dropdown hidden and moves focus to the checkbox", async () => {
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(true);
        selectOrganization();

        await submit();
        fixture.detectChanges();

        expect(byId(selectId)).toBeNull();
        expect(document.activeElement).toBe(byId(checkboxId).nativeElement);
      });

      it("shows the same inline error for a file the SDK imports, which can't go to an org without a folder", async () => {
        stagingService.stage({
          kind: "sdk",
          format: "keepasskdbx",
          file: new Uint8Array([1]),
          credentials: { kind: "password", password: "pw" },
        });
        await setup();
        selectOrganization();

        await submit();
        fixture.detectChanges();

        expect(component().moveToSharedFolderControl.errors).toEqual(requiredError);
        expect(toastService.showToast).not.toHaveBeenCalled();
        expect(importService.importWithSdk).not.toHaveBeenCalled();
      });

      it("shows the error on the dropdown, and focuses it, when the box is checked and no folder is chosen", async () => {
        stageParsed();
        await setup();
        selectOrganization();
        component().moveToSharedFolderControl.setValue(true);
        fixture.detectChanges();

        await submit();
        fixture.detectChanges();

        expect(component().sharedFolderControl.touched).toBe(true);
        expect(inlineErrorText()).toBe(true);
        expect(byId(selectId).nativeElement.contains(document.activeElement)).toBe(true);
        // The dropdown's own error is already a live region.
        expect(liveAnnouncer.announce).not.toHaveBeenCalled();
        expect(toastService.showToast).not.toHaveBeenCalled();
        expect(importService.importImportResult).not.toHaveBeenCalled();
      });

      it("clears the error when the box is checked", async () => {
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(true);
        selectOrganization();
        await submit();

        component().moveToSharedFolderControl.setValue(true);
        fixture.detectChanges();

        expect(component().moveToSharedFolderControl.errors).toBeNull();
        expect(byId(selectId)).not.toBeNull();
      });

      it("clears the error when the destination changes, even back to the same org", async () => {
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(true);
        selectOrganization();
        await submit();

        selectOrganization("organization:b");
        selectOrganization("organization:a");

        expect(component().moveToSharedFolderControl.errors).toBeNull();
        expect(component().moveToSharedFolderControl.touched).toBe(false);
        expect(inlineErrorText()).toBe(false);
      });

      it("imports into the org without a folder when every item already has a collection", async () => {
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(false);
        selectOrganization();

        await submit();

        expect(component().moveToSharedFolderControl.errors).toBeNull();
        expect(importService.importImportResult).toHaveBeenCalled();
      });
    });

    describe("an org where the user manages no shared folder", () => {
      const calloutShown = () =>
        (fixture.nativeElement as HTMLElement).textContent?.includes(
          "importNoSharedFoldersForOrg:No Folders Co",
        );
      const selectOrg = () => {
        component().destinationControl.setValue("organization:n");
        fixture.detectChanges();
      };
      const offerOrg = (extra: Partial<ImportDestinationOption> = {}) =>
        destinations$.next({
          options: [myVault, organization("n", "No Folders Co", extra)],
          hasStep: true,
        });

      it("is offered as a card, with no checkbox", async () => {
        offerOrg();
        await setup();

        expect(cards().map((card) => card.nativeElement.textContent)).toEqual([
          expect.stringContaining("myVault"),
          expect.stringContaining("No Folders Co"),
        ]);
        selectOrg();
        expect(byId("import-destination_input_move-to-shared-folder")).toBeNull();
      });

      it("shows a callout, announces it, and imports nothing when items would be unassigned", async () => {
        offerOrg();
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(true);
        selectOrg();

        await submit();
        fixture.detectChanges();

        expect(calloutShown()).toBe(true);
        expect(liveAnnouncer.announce).toHaveBeenCalledWith(
          "importNoSharedFoldersForOrg:No Folders Co",
          "assertive",
        );
        expect(importService.importImportResult).not.toHaveBeenCalled();
        expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
        expect(stagingService.current()).toBeDefined();
      });

      it("shows the callout for a file the SDK imports, which can't go to an org without a folder", async () => {
        offerOrg();
        stagingService.stage({
          kind: "sdk",
          format: "keepasskdbx",
          file: new Uint8Array([1]),
          credentials: { kind: "password", password: "pw" },
        });
        await setup();
        selectOrg();

        await submit();
        fixture.detectChanges();

        expect(calloutShown()).toBe(true);
        expect(importService.importWithSdk).not.toHaveBeenCalled();
      });

      it("clears the callout when the destination changes", async () => {
        offerOrg();
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(true);
        selectOrg();
        await submit();

        component().destinationControl.setValue("myVault");
        fixture.detectChanges();

        expect(calloutShown()).toBe(false);
      });

      it("imports without a folder when every item already has a collection, without the admin allowance", async () => {
        offerOrg();
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(false);
        selectOrg();

        await submit();
        fixture.detectChanges();

        expect(calloutShown()).toBe(false);
        expect(importService.importImportResult).toHaveBeenCalledWith(
          expect.anything(),
          "n",
          undefined,
          false,
        );
      });

      it("lets an org that allows unassigned items import with no folder, and says so to the import", async () => {
        offerOrg({ allowsUnassignedItems: true });
        stageParsed();
        await setup();
        destinationService.hasUnassignedItems.mockResolvedValue(true);
        selectOrg();

        await submit();

        expect(destinationService.hasUnassignedItems).not.toHaveBeenCalled();
        expect(calloutShown()).toBe(false);
        expect(importService.importImportResult).toHaveBeenCalledWith(
          expect.anything(),
          "n",
          undefined,
          true,
        );
      });

      it("passes the allowance to an SDK import too", async () => {
        offerOrg({ allowsUnassignedItems: true });
        const file = new Uint8Array([1]);
        const credentials = { kind: "password", password: "pw" } as const;
        stagingService.stage({ kind: "sdk", format: "keepasskdbx", file, credentials });
        importService.importWithSdk.mockResolvedValue({ ciphers: [] } as any);
        await setup();
        selectOrg();

        await submit();

        expect(importService.importWithSdk).toHaveBeenCalledWith(
          "keepasskdbx",
          file,
          credentials,
          "n",
          undefined,
          true,
        );
      });
    });

    describe("return button", () => {
      const returnUrl = "/organizations/a/access-intelligence?source=import&status=success";
      const orgImport = () =>
        destinations$.next({
          options: [
            organization("a", "Acme Co", {
              allowsUnassignedItems: true,
              lockedToOrganization: true,
            }),
          ],
          hasStep: true,
        });
      const dialogDataOf = (dialog: unknown) => {
        const call = dialogService.open.mock.calls.find((c) => c[0] === dialog);
        return (call?.[1] as { data: Record<string, unknown> } | undefined)?.data;
      };
      // Without a page to return to the confirmation dialog shows, which has no return button.
      const expectNoReturnButton = () => {
        expect(dialogDataOf(ImportSuccessDialogComponent)).toBeUndefined();
        expect(dialogDataOf(ImportConfirmationDialogComponent)).toBeDefined();
        expect(dialogDataOf(ImportConfirmationDialogComponent)).not.toHaveProperty("returnUrl");
      };

      it("leads the success dialog back to Access Intelligence for an organization import", async () => {
        orgImport();
        stageParsed();
        await setup();
        fixture.componentRef.setInput("returnTo", "access-intelligence");

        await submit();

        expect(dialogDataOf(ImportSuccessDialogComponent)).toEqual(
          expect.objectContaining({ returnUrl, returnLabel: "goToAccessIntelligence" }),
        );
      });

      it("leads the skipped-items dialog back too", async () => {
        orgImport();
        stageParsed();
        await setup();
        fixture.componentRef.setInput("returnTo", "access-intelligence");
        const skipped = new ImportResult();
        skipped.errors = [{ message: "bad item" } as any];
        importService.importImportResult.mockResolvedValue(skipped);

        await submit();

        expect(dialogDataOf(ImportSkippedItemsDialogComponent)).toEqual(
          expect.objectContaining({ returnUrl, returnLabel: "goToAccessIntelligence" }),
        );
      });

      it("adds no button without a returnTo", async () => {
        orgImport();
        stageParsed();
        await setup();

        await submit();

        expectNoReturnButton();
      });

      it("adds no button for a returnTo it does not know", async () => {
        orgImport();
        stageParsed();
        await setup();
        fixture.componentRef.setInput("returnTo", "https://evil.example");

        await submit();

        expectNoReturnButton();
      });

      it("imports and finishes normally when returnTo is an inherited object name", async () => {
        orgImport();
        stageParsed();
        await setup();
        fixture.componentRef.setInput("returnTo", "__proto__");
        const continueSpy = jest.fn();
        component().continue.subscribe(continueSpy);

        await submit();

        expect(importService.importImportResult).toHaveBeenCalledTimes(1);
        expectNoReturnButton();
        expect(stagingService.current()).toBeUndefined();
        expect(continueSpy).toHaveBeenCalledTimes(1);
      });

      it("clears the staged items and continues even when showing the result fails after the import", async () => {
        orgImport();
        stageParsed();
        await setup();
        dialogService.open.mockImplementation(() => {
          throw new Error("dialog failed for Acme Co");
        });
        const continueSpy = jest.fn();
        component().continue.subscribe(continueSpy);

        await submit();

        expect(importService.importImportResult).toHaveBeenCalledTimes(1);
        expect(logService.error).toHaveBeenCalledWith("Showing the import result failed:", "Error");
        expect(stagingService.current()).toBeUndefined();
        expect(continueSpy).toHaveBeenCalledTimes(1);
      });

      it("adds no button for a personal import into an organization, as only the admin console has one", async () => {
        destinations$.next({
          options: [myVault, organization("a", "Acme Co", { allowsUnassignedItems: true })],
          hasStep: true,
        });
        stageParsed();
        await setup();
        fixture.componentRef.setInput("returnTo", "access-intelligence");
        component().destinationControl.setValue("organization:a");
        fixture.detectChanges();

        await submit();

        expectNoReturnButton();
      });

      it("adds no button for an import into My vault", async () => {
        stageParsed();
        await setup();
        fixture.componentRef.setInput("returnTo", "access-intelligence");

        await submit();

        expectNoReturnButton();
      });
    });

    it("does not run the unassigned-items check for My vault", async () => {
      stageParsed();
      await setup();
      destinationService.hasUnassignedItems.mockResolvedValue(true);

      await submit();

      expect(destinationService.hasUnassignedItems).not.toHaveBeenCalled();
      expect(importService.importImportResult).toHaveBeenCalled();
    });

    it("shows the error dialog, keeps the items staged, and logs only the error name when the import fails", async () => {
      stageParsed();
      await setup();
      importService.importImportResult.mockRejectedValue(
        new TypeError('[Login] "Bank of Acme": server said no'),
      );
      const continueSpy = jest.fn();
      component().continue.subscribe(continueSpy);

      await submit();

      expect(dialogService.open).toHaveBeenCalledWith(
        ImportErrorDialogComponent,
        expect.objectContaining({ data: expect.any(Error) }),
      );
      expect(logService.error).toHaveBeenCalledWith("Import failed:", "TypeError");
      expect(JSON.stringify(logService.error.mock.calls)).not.toContain("Bank of Acme");
      expect(stagingService.current()).toBeDefined();
      expect(continueSpy).not.toHaveBeenCalled();
    });

    it("imports a fresh copy on a retry, never the object an earlier attempt rewrote", async () => {
      stageParsed();
      await setup();
      importService.importImportResult.mockRejectedValueOnce(new Error("boom"));

      await submit();
      await submit();

      const [first] = importService.importImportResult.mock.calls[0];
      const [second] = importService.importImportResult.mock.calls[1];
      expect(second).not.toBe(first);
    });

    describe("a staged SDK file", () => {
      const file = new Uint8Array([1, 2, 3]);
      const credentials = { kind: "password", password: "pw" } as const;

      beforeEach(() => {
        stagingService.stage({ kind: "sdk", format: "keepasskdbx", file, credentials });
      });

      it("imports to My vault with its credentials and no organization, and never parses ahead", async () => {
        await setup();
        importService.importWithSdk.mockResolvedValue({ ciphers: [] } as any);

        await submit();

        expect(importService.importWithSdk).toHaveBeenCalledWith(
          "keepasskdbx",
          file,
          credentials,
          undefined,
          undefined,
          false,
        );
        expect(importService.importImportResult).not.toHaveBeenCalled();
        expect(importService.parse).not.toHaveBeenCalled();
      });

      it("refuses an organization when no shared folder is chosen, before the sharing dialog, as the SDK always would", async () => {
        destinations$.next({
          options: [
            myVault,
            organization("a", "Acme Co", { sharedFolders: [folder("f1", "a", "Alpha")] }),
          ],
          hasStep: true,
        });
        await setup();
        component().destinationControl.setValue("organization:a");
        fixture.detectChanges();

        await submit();

        expect(component().moveToSharedFolderControl.errors).toEqual({
          sharedFolderRequired: { message: "importSharedFolderRequired" },
        });
        expect(toastService.showToast).not.toHaveBeenCalled();
        expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
        expect(importService.importWithSdk).not.toHaveBeenCalled();
        expect(stagingService.current()).toBeDefined();
      });

      it("imports into the chosen shared folder of an organization once sharing is confirmed", async () => {
        const alpha = folder("f1", "a", "Alpha");
        destinations$.next({
          options: [myVault, organization("a", "Acme Co", { sharedFolders: [alpha] })],
          hasStep: true,
        });
        await setup();
        importService.importWithSdk.mockResolvedValue({ ciphers: [] } as any);
        component().destinationControl.setValue("organization:a");
        component().moveToSharedFolderControl.setValue(true);
        component().sharedFolderControl.setValue(alpha);
        fixture.detectChanges();

        await submit();

        expect(dialogService.openSimpleDialog).toHaveBeenCalled();
        expect(importService.importWithSdk).toHaveBeenCalledWith(
          "keepasskdbx",
          file,
          credentials,
          "a",
          alpha,
          false,
        );
      });

      it("imports into My items with the organization and its default collection", async () => {
        const items = myItems("a", "Acme Co");
        destinations$.next({
          options: [items, organization("a", "Acme Co")],
          hasStep: true,
        });
        await setup();
        importService.importWithSdk.mockResolvedValue({ ciphers: [] } as any);

        await submit();

        expect(importService.importWithSdk).toHaveBeenCalledWith(
          "keepasskdbx",
          file,
          credentials,
          "a",
          items.defaultCollection,
          false,
        );
      });
    });

    describe("a staged Keeper vault", () => {
      it("reshapes a copy for an organization, and leaves the staged original alone", async () => {
        const staged = stageParsed();
        await setup();
        component().destinationControl.setValue("organization:a");
        fixture.detectChanges();

        await submit();

        expect(importService.toOrganizationShape).toHaveBeenCalledTimes(1);
        const [reshaped, org] = importService.toOrganizationShape.mock.calls[0];
        expect(org).toBe("a");
        expect(reshaped).not.toBe(staged);
        expect(importService.importImportResult.mock.calls[0][0]).toBe(reshaped);
      });

      it("keeps the personal shape for My vault", async () => {
        stageParsed();
        await setup();

        await submit();

        expect(importService.toOrganizationShape).not.toHaveBeenCalled();
      });
    });

    describe("a staged file", () => {
      const importer = {} as any;
      // `null` is a file credential parsing could not parse, so it has no counts; `undefined` takes
      // the default.
      const stageFile = (counts: ItemTypeCounts | null = { [CipherType.Login]: 5 }) =>
        stagingService.stage({
          kind: "file",
          importType: "dashlane",
          format: "dashlanecsv",
          contents: "a,b",
          filePassword: null,
          itemTypeCounts: counts ?? undefined,
        });

      beforeEach(() => {
        importService.getImporter.mockReturnValue(importer);
        importService.parse.mockImplementation(() => {
          const parsed = new ImportResult();
          parsed.success = true;
          return Promise.resolve(parsed);
        });
      });

      it("parses it again for My vault with no organization, and imports that result", async () => {
        stageFile();
        await setup();

        await submit();

        expect(importService.getImporter).toHaveBeenCalledWith(
          "dashlanecsv",
          expect.any(Function),
          undefined,
        );
        expect(importService.parse).toHaveBeenCalledWith(importer, "a,b");
        const parsed = await importService.parse.mock.results[0].value;
        expect(importService.importImportResult.mock.calls[0][0]).toBe(parsed);
      });

      it("opens the confirmation with the staged file name, for the delete-the-file tip", async () => {
        stagingService.stage({
          kind: "file",
          importType: "dashlane",
          format: "dashlanecsv",
          contents: "a,b",
          filePassword: null,
          itemTypeCounts: undefined,
          importedFile: { name: "export.csv" },
        });
        await setup();

        await submit();

        expect(dialogService.open).toHaveBeenCalledWith(
          ImportConfirmationDialogComponent,
          expect.objectContaining({
            data: expect.objectContaining({ importedFile: { name: "export.csv" } }),
          }),
        );
      });

      it("opens the confirmation without a file name for a staged Keeper vault", async () => {
        stageParsed();
        await setup();

        await submit();

        expect(dialogService.open).toHaveBeenCalledWith(
          ImportConfirmationDialogComponent,
          expect.objectContaining({ data: expect.objectContaining({ importedFile: undefined }) }),
        );
      });

      it("parses it with the chosen organization, so the importer shapes its result for it", async () => {
        stageFile();
        await setup();
        component().destinationControl.setValue("organization:a");
        fixture.detectChanges();

        await submit();

        expect(importService.getImporter).toHaveBeenCalledWith(
          "dashlanecsv",
          expect.any(Function),
          "a",
        );
      });

      it("parses it with the organization for My items too, which is an organization collection", async () => {
        destinations$.next({
          options: [myItems("a", "Acme Co"), organization("a", "Acme Co")],
          hasStep: true,
        });
        stageFile();
        await setup();

        await submit();

        expect(importService.getImporter).toHaveBeenCalledWith(
          "dashlanecsv",
          expect.any(Function),
          "a",
        );
      });

      it("checks the organization-shaped result for unassigned items", async () => {
        stageFile();
        await setup();
        component().destinationControl.setValue("organization:a");
        fixture.detectChanges();

        await submit();

        const parsed = await importService.parse.mock.results[0].value;
        expect(destinationService.hasUnassignedItems).toHaveBeenCalledWith(parsed, "a");
      });

      it("labels Import with the counts credential parsing found", async () => {
        stageFile({ [CipherType.Login]: 1 });
        await setup();

        expect(component().importLabel()).toBe("importItemsSingular");
      });

      it("drops a type the selected destination restricts from the label", async () => {
        destinations$.next({
          options: [
            {
              ...myVault,
              restrictions: [{ organizationName: "Acme Co", types: [CipherType.Card] }],
              removedTypes: [CipherType.Card],
            },
            organization("b", "Beta Co"),
          ],
          hasStep: true,
        });
        stageFile({ [CipherType.Login]: 2, [CipherType.Card]: 3 });
        await setup();

        expect(component().importLabel()).toBe("importItemsCount:2");

        component().destinationControl.setValue("organization:b");
        fixture.detectChanges();

        expect(component().importLabel()).toBe("importItemsCount:5");
      });

      it("labels Import plainly when credential parsing could not parse the file", async () => {
        stageFile(null);
        await setup();

        expect(component().importLabel()).toBe("importVerb");
      });

      it("answers the importer's password question with the one credential parsing kept, without asking again", async () => {
        stagingService.stage({
          kind: "file",
          importType: "dashlane",
          format: "dashlanecsv",
          contents: "a,b",
          filePassword: "file-secret",
          itemTypeCounts: { [CipherType.Login]: 5 },
        });
        await setup();

        await submit();

        const askForPassword = importService.getImporter.mock.calls[0][1];
        expect(await askForPassword()).toBe("file-secret");
        expect(dialogService.open).not.toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ ariaModal: true }),
        );
      });

      it("parses afresh on a retry after a failure", async () => {
        stageFile();
        await setup();
        importService.importImportResult.mockRejectedValueOnce(new Error("boom"));

        await submit();
        await submit();

        expect(importService.parse).toHaveBeenCalledTimes(2);
        const first = await importService.parse.mock.results[0].value;
        const second = await importService.parse.mock.results[1].value;
        expect(second).not.toBe(first);
      });

      it("reads a file only its organization's key opens, which credential parsing could not parse", async () => {
        stageFile(null);
        await setup();
        component().destinationControl.setValue("organization:a");
        fixture.detectChanges();

        await submit();

        expect(component().importLabel()).toBe("importVerb");
        expect(importService.getImporter).toHaveBeenCalledWith(
          "dashlanecsv",
          expect.any(Function),
          "a",
        );
        expect(importService.importImportResult).toHaveBeenCalled();
      });

      it("shows the account-mismatch toast, not the error dialog, when the key still can't open it", async () => {
        stageFile(null);
        await setup();
        importService.parse.mockRejectedValue(
          new ImportResultError("importEncKeyError", ImportResultErrorKey.AccountMismatch),
        );

        await submit();

        expect(toastService.showToast).toHaveBeenCalledWith(
          expect.objectContaining({ variant: "error", message: "importEncryptionKeyMismatch" }),
        );
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(importService.importImportResult).not.toHaveBeenCalled();
        expect(stagingService.current()).toBeDefined();
      });

      it("shows the too-much-data toast, not the error dialog, when the server refuses the size", async () => {
        stageFile();
        await setup();
        importService.importImportResult.mockRejectedValue(
          new ImportResultError("importTooMuchData", ImportResultErrorKey.TooMuchData),
        );

        await submit();

        expect(toastService.showToast).toHaveBeenCalledWith(
          expect.objectContaining({ variant: "error", message: "importTooMuchData" }),
        );
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(stagingService.current()).toBeDefined();
      });

      it("shows the error dialog, logging only the error name, when it can't be parsed", async () => {
        stageFile();
        await setup();
        importService.parse.mockRejectedValue(new TypeError('row 3: "Bank of Acme"'));

        await submit();

        expect(dialogService.open).toHaveBeenCalledWith(
          ImportErrorDialogComponent,
          expect.objectContaining({ data: expect.any(Error) }),
        );
        expect(logService.error).toHaveBeenCalledWith("Import failed:", "TypeError");
        expect(JSON.stringify(logService.error.mock.calls)).not.toContain("Bank of Acme");
      });

      it("stops with the format error when there is no importer for the format", async () => {
        stageFile();
        await setup();
        importService.getImporter.mockReturnValue(null);

        await submit();

        expect(importService.parse).not.toHaveBeenCalled();
        expect(dialogService.open).toHaveBeenCalled();
      });
    });

    describe("a staged 1Password account", () => {
      const account = { email: "user@example.com", subdomain: "acme", domain: "Global" } as const;
      const signIn = { method: "password", secretKey: "A3-KEY", password: "pw" } as const;
      const imported = {
        imported: { ciphers: [{ type: 1, count: 1 }], folders: 0, collections: 0 },
        skipped_vaults: [] as never[],
        skipped_items: [] as never[],
      };
      const flush = () => new Promise((resolve) => setTimeout(resolve));

      beforeEach(() => {
        stagingService.stage({ kind: "onepassword", account, signIn });
      });

      it("imports into My vault with the account, then continues and drops what was staged", async () => {
        await setup();
        importService.importOnePassword.mockResolvedValue(imported as any);
        const continueSpy = jest.fn();
        component().continue.subscribe(continueSpy);

        await submit();
        await flush();

        expect(importService.importOnePassword).toHaveBeenCalledWith(
          {
            credentials: {
              username: "user@example.com",
              password: "pw",
              account_key: "A3-KEY",
              sign_in_address: { subdomain: "acme", domain: "Global" },
            },
            twoFactorUi: expect.anything(),
          },
          undefined,
          undefined,
          false,
        );
        expect(importService.importImportResult).not.toHaveBeenCalled();
        expect(continueSpy).toHaveBeenCalledTimes(1);
        expect(stagingService.current()).toBeUndefined();
      });

      it("refuses an organization when no shared folder is chosen, as it has no items to inspect", async () => {
        destinations$.next({
          options: [
            myVault,
            organization("a", "Acme Co", { sharedFolders: [folder("f1", "a", "Alpha")] }),
          ],
          hasStep: true,
        });
        await setup();
        component().destinationControl.setValue("organization:a");
        fixture.detectChanges();

        await submit();

        expect(component().moveToSharedFolderControl.errors).toEqual({
          sharedFolderRequired: { message: "importSharedFolderRequired" },
        });
        expect(importService.importOnePassword).not.toHaveBeenCalled();
      });

      it("hands a refused Secret Key back to step 2 with it kept, and shows nothing here", async () => {
        await setup();
        importService.importOnePassword.mockRejectedValue(
          importError("OnePasswordInvalidSecretKey"),
        );
        const back = jest.fn();
        component().back.subscribe(back);

        await submit();
        await flush();

        expect(back).toHaveBeenCalledTimes(1);
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(toastService.showToast).not.toHaveBeenCalled();
        expect(stagingService.current()).toBeUndefined();
        expect(stagingService.takeOnePasswordStepReturn()).toEqual({
          account,
          error: {
            screen: "credentials",
            secretKey: "A3-KEY",
            rejection: { field: "secretKey", message: "enterValidSecretKey" },
          },
        });
      });

      it("stays on the step with a toast for a failure the user can't correct", async () => {
        await setup();
        importService.importOnePassword.mockRejectedValue(importError("OnePasswordNetwork"));
        const back = jest.fn();
        const continueSpy = jest.fn();
        component().back.subscribe(back);
        component().continue.subscribe(continueSpy);

        await submit();
        await flush();

        expect(toastService.showToast).toHaveBeenCalledWith({
          variant: "error",
          title: undefined,
          message: "onePasswordImportError",
        });
        expect(back).not.toHaveBeenCalled();
        expect(continueSpy).not.toHaveBeenCalled();
        expect(stagingService.current()).toBeDefined();
        expect(component().importing()).toBe(false);
      });

      it("shows the verification code prompt in place of the form, and Import answers it", async () => {
        let code: string | undefined;
        importService.importOnePassword.mockImplementation(async (request) => {
          code = await request.twoFactorUi.provideTotp(0);
          return imported as any;
        });
        await setup();

        await submit();
        await flush();
        fixture.detectChanges();

        expect(fixture.debugElement.query(By.css("importer-onepassword-prompt"))).not.toBeNull();
        expect(cards()).toHaveLength(0);
        expect(component().importLabel()).toBe("continue");
        // The button that answers the prompt, and Back that calls it off, stay usable.
        expect(component().importDisabled()).toBe(false);
        expect(component().backDisabled()).toBe(false);

        const input = byId("importer-controls_input_onepassword-code")
          .nativeElement as HTMLInputElement;
        input.value = "123 456";
        input.dispatchEvent(new Event("input"));
        await submit();
        await flush();

        expect(code).toBe("123456");
        expect(importService.importOnePassword).toHaveBeenCalledTimes(1);
      });

      it("ignores a second press, and disables Import and Back, while the result is being shown", async () => {
        let finishSync: (synced: boolean) => void = () => undefined;
        syncService.fullSync.mockReturnValue(new Promise((resolve) => (finishSync = resolve)));
        importService.importOnePassword.mockResolvedValue(imported as any);
        await setup();

        await submit();
        await flush();
        expect(component().importing()).toBe(true);
        expect(component().importDisabled()).toBe(true);
        expect(component().backDisabled()).toBe(true);
        await submit();

        expect(importService.importOnePassword).toHaveBeenCalledTimes(1);
        finishSync(true);
        await flush();
        expect(stagingService.current()).toBeUndefined();
      });

      it("disables Import, as step 2 disables Continue, while the single sign-on window is open", async () => {
        importService.importOnePasswordSso.mockImplementation(async (request) => {
          await request.ui.performSsoLogin("https://login.example", "onepassword://redirect");
          throw importError("OnePasswordCanceled");
        });
        stagingService.stage({ kind: "onepassword", account, signIn: { method: "sso" } });
        await setup();
        // The sign-in window never answers: the wait is what is under test.
        const ssoBrowser = TestBed.inject(OnePasswordSsoBrowser);
        jest.spyOn(ssoBrowser, "login").mockReturnValue(new Promise(() => undefined));

        await submit();
        await flush();
        fixture.detectChanges();

        expect(component().onePasswordUi.stage().kind).toBe("ssoLogin");
        expect(component().importDisabled()).toBe(true);
        expect(component().backDisabled()).toBe(false);
      });

      it("calls a waiting prompt off when the step is destroyed any other way", async () => {
        let code: string | undefined = "unset";
        importService.importOnePassword.mockImplementation(async (request) => {
          code = await request.twoFactorUi.provideTotp(0);
          throw importError("OnePasswordCanceled");
        });
        await setup();
        await submit();
        await flush();

        fixture.destroy();
        await flush();

        expect(code).toBeUndefined();
      });

      it("calls a waiting prompt off when the user goes back", async () => {
        let code: string | undefined = "unset";
        importService.importOnePassword.mockImplementation(async (request) => {
          code = await request.twoFactorUi.provideTotp(0);
          throw importError("OnePasswordCanceled");
        });
        await setup();
        await submit();
        await flush();

        component().onBack();
        await flush();

        expect(code).toBeUndefined();
        expect(toastService.showToast).not.toHaveBeenCalled();
      });
    });

    describe("a KeePass file the SDK rejects", () => {
      const stageKdbx = (importedFile?: { name: string }) =>
        stagingService.stage({
          kind: "sdk",
          format: "keepasskdbx",
          file: new Uint8Array([1, 2, 3]),
          credentials: {
            kind: "passwordWithKeyFile",
            password: "wrong",
            keyFile: new Uint8Array([9, 8]),
            keyFileName: "my.key",
          },
          importedFile,
        });
      const rejectWith = (sdkKey: string) => {
        importService.importWithSdk.mockRejectedValue(new Error("raw"));
        importService.sdkErrorMessageKey.mockReturnValue(sdkKey);
      };

      it.each([
        ["invalidFilePassword", { field: "kdbxPassword", messageKey: "kdbxPasswordInvalidV2" }],
        [
          "kdbxWrongFileType",
          { field: "file", messageKey: "fileTypeNotSupportedV2", args: [".kdbx"] },
        ],
        ["kdbxCorruptOrOutdated", { field: "file", messageKey: "importFileStructureInvalid" }],
        ["kdbxFileTooLarge", { field: "file", messageKey: "kdbxFileTooLarge" }],
      ])("hands the import back to the step that chose the file for %s", async (sdkKey, error) => {
        stageKdbx({ name: "db.kdbx" });
        await setup();
        rejectWith(sdkKey);
        const back = jest.fn();
        component().back.subscribe(back);

        await submit();

        expect(back).toHaveBeenCalledTimes(1);
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(toastService.showToast).not.toHaveBeenCalled();
        // The staged bytes were zeroed on leaving; what was handed back is a copy.
        expect(stagingService.current()).toBeUndefined();
        expect(stagingService.takeFileStepReturn()).toEqual({
          format: "keepasskdbx",
          file: { name: "db.kdbx", bytes: new Uint8Array([1, 2, 3]) },
          password: "wrong",
          keyFile: { name: "my.key", bytes: new Uint8Array([9, 8]) },
          error,
        });
      });

      it("names the file export.kdbx when it had no name", async () => {
        stageKdbx();
        await setup();
        rejectWith("kdbxCorruptOrOutdated");

        await submit();

        expect(stagingService.takeFileStepReturn()?.file.name).toBe("export.kdbx");
      });

      it("hands back no key file when none was chosen", async () => {
        stagingService.stage({
          kind: "sdk",
          format: "keepasskdbx",
          file: new Uint8Array([1]),
          credentials: { kind: "passwordWithKeyFile", password: "wrong", keyFile: null },
        });
        await setup();
        rejectWith("invalidFilePassword");

        await submit();

        expect(stagingService.takeFileStepReturn()?.keyFile).toBeNull();
      });

      it("still opens the error dialog for an SDK error that is not a KeePass failure", async () => {
        stageKdbx();
        await setup();
        rejectWith("someOtherKey");
        const back = jest.fn();
        component().back.subscribe(back);

        await submit();

        const call = dialogService.open.mock.calls.find((c) => c[0] === ImportErrorDialogComponent);
        expect((call?.[1] as { data: Error }).data.message).toBe("someOtherKey");
        expect(back).not.toHaveBeenCalled();
        expect(stagingService.takeFileStepReturn()).toBeUndefined();
      });

      it("does not show the empty-file toast when the SDK imports only collections", async () => {
        stageKdbx();
        await setup();
        importService.importWithSdk.mockResolvedValue({ ciphers: [], folders: 0, collections: 2 });

        await submit();

        expect(toastService.showToast).not.toHaveBeenCalledWith(
          expect.objectContaining({ message: "importFileEmpty" }),
        );
      });

      it("shows the empty-file toast and stays when the SDK imports nothing", async () => {
        stageKdbx();
        await setup();
        importService.importWithSdk.mockResolvedValue({ ciphers: [], folders: 0, collections: 0 });
        const back = jest.fn();
        component().back.subscribe(back);

        await submit();

        expect(toastService.showToast).toHaveBeenCalledWith(
          expect.objectContaining({ variant: "error", message: "importFileEmpty" }),
        );
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(back).not.toHaveBeenCalled();
        expect(stagingService.current()).toBeDefined();
      });
    });

    it("does nothing when nothing is staged", async () => {
      await setup();

      await submit();

      expect(importService.importImportResult).not.toHaveBeenCalled();
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
    });

    it("keeps Import enabled once the destinations have loaded", async () => {
      stageParsed();
      await setup();

      expect(importButton().getAttribute("aria-disabled")).not.toBe("true");
    });
  });

  describe("Back and leaving", () => {
    it("drops the staged items and emits back", async () => {
      stageParsed();
      await setup();
      const backSpy = jest.fn();
      component().back.subscribe(backSpy);

      component().onBack();

      expect(stagingService.current()).toBeUndefined();
      expect(backSpy).toHaveBeenCalledTimes(1);
    });

    it("drops the staged items when the component is destroyed", async () => {
      stageParsed();
      await setup();

      fixture.destroy();

      expect(stagingService.current()).toBeUndefined();
    });
  });
});
