import { Injector, NgZone } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, NEVER, of, Subject } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { BroadcasterService } from "@bitwarden/common/platform/abstractions/broadcaster.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DialogService } from "@bitwarden/components";
import { ALL_ITEMS_SCOPE, MY_ITEMS_ROUTE, VaultScope, VaultScopeType } from "@bitwarden/vault";

import { ImportDesktopComponent } from "../../../app/tools/import/import-desktop.component";

import { VaultComponent } from "./vault.component";

const organizationId = "5bb2e4b0-5d4e-4a58-9a6a-3a5f5b8c2f11" as OrganizationId;
const sharedFolderId = "9c1d7e2a-3b4f-4c5d-8e6f-7a8b9c0d1e2f";

describe("VaultComponent search focus", () => {
  let host: HTMLElement;
  let search: HTMLInputElement;
  let component: VaultComponent<CipherView>;
  let dispatch: (message: { command: string; windowIsFocused?: boolean }) => void;

  beforeEach(() => {
    host = document.createElement("div");
    search = document.createElement("input");
    host.appendChild(document.createElement("bit-search")).appendChild(search);
    document.body.appendChild(host);

    // Exercise the real message subscription while keeping the vault data streams idle.
    const broadcasterService = mock<BroadcasterService>();
    broadcasterService.subscribe.mockImplementation((_id, callback) => {
      dispatch = callback;
    });
    component = Object.assign(Object.create(VaultComponent.prototype), {
      elementRef: { nativeElement: host },
      injector: TestBed.inject(Injector),
      ngZone: TestBed.inject(NgZone),
      broadcasterService,
      accountService: { activeAccount$: of({ id: "user-1" }) },
      route: { queryParams: of({}) },
      vaultScope$: NEVER,
      collectionService: { decryptedCollections$: () => NEVER },
      cipherService: { cipherListViewsIncludingRestricted$: () => NEVER },
      restrictedItemTypesService: { restricted$: NEVER },
      refresh$: NEVER,
      destroy$: new Subject<void>(),
      vaultBatchBarService: { completed$: NEVER },
      cipherActionService: { cipherModified$: NEVER },
      vaultItemTransferService: { enforceOrganizationDataOwnership: jest.fn() },
      newExperienceDialogService: { conditionallyOpen: jest.fn() },
      changeDetectorRef: { detectChanges: jest.fn() },
    });
  });

  afterEach(() => {
    component.ngOnDestroy();
    host.remove();
  });

  async function openVault() {
    await component.ngOnInit();
    TestBed.tick();
  }

  it("focuses search on entry when the table has no autofocus directive", async () => {
    await openVault();
    expect(document.activeElement).toBe(search);
  });

  it("defers initial focus to the shared table but still handles window restore", async () => {
    search.parentElement!.setAttribute("appAutofocus", "");
    await openVault();
    expect(document.activeElement).not.toBe(search);

    dispatch({ command: "windowIsFocused", windowIsFocused: true });
    expect(document.activeElement).toBe(search);
  });

  it("only refocuses the mounted vault on a positive window focus notification", async () => {
    await openVault();
    search.blur();
    dispatch({ command: "windowIsFocused", windowIsFocused: false });
    dispatch({ command: "windowIsFocused" });
    expect(document.activeElement).not.toBe(search);

    dispatch({ command: "windowIsFocused", windowIsFocused: true });
    expect(document.activeElement).toBe(search);
  });

  it("preserves the current search selection on restore", async () => {
    await openVault();
    search.value = "example";
    search.setSelectionRange(2, 2);
    dispatch({ command: "windowIsFocused", windowIsFocused: true });

    expect(document.activeElement).toBe(search);
    expect(search.selectionStart).toBe(2);
    expect(search.selectionEnd).toBe(2);
  });

  it("selects the current query for an explicit Find command", async () => {
    await openVault();
    search.blur();
    search.value = "example";
    dispatch({ command: "focusSearch" });

    expect(document.activeElement).toBe(search);
    expect(search.selectionStart).toBe(0);
    expect(search.selectionEnd).toBe(search.value.length);
  });

  it("leaves another editable field focused on window restore", async () => {
    await openVault();
    const field = host.appendChild(document.createElement("input"));
    field.focus();
    dispatch({ command: "windowIsFocused", windowIsFocused: true });

    expect(document.activeElement).toBe(field);
  });

  it("does not move focus behind a modal or item drawer", async () => {
    await openVault();
    search.blur();
    dispatch({ command: "modalShown" });
    dispatch({ command: "windowIsFocused", windowIsFocused: true });
    expect(document.activeElement).not.toBe(search);

    dispatch({ command: "modalClosed" });
    Object.assign(component, { activeDrawerRef: { close: jest.fn() } });
    dispatch({ command: "windowIsFocused", windowIsFocused: true });
    expect(document.activeElement).not.toBe(search);
  });
});

// The component injects dozens of services for the whole vault page. `openImport` uses five of
// them, so it is run on the component's prototype with just those.
describe("VaultComponent openImport", () => {
  const configService = mock<ConfigService>();
  const router = mock<Router>();
  const dialogService = mock<DialogService>();

  const openImport = (options: { importUpgrade: boolean; scope: VaultScope }) => {
    configService.getFeatureFlag.mockImplementation((flag) =>
      Promise.resolve(flag === FeatureFlag.ImportUpgrade ? options.importUpgrade : false),
    );
    const component = Object.assign(Object.create(VaultComponent.prototype), {
      configService,
      router,
      dialogService,
      vaultScope: () => options.scope,
      vaultNav: () => undefined,
    }) as unknown as { openImport(): Promise<void> };
    return component.openImport();
  };

  const organizationScope = (collectionId?: string): VaultScope => ({
    type: VaultScopeType.Organization,
    organizationId,
    collectionId: collectionId as never,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    router.navigate.mockResolvedValue(true);
  });

  describe("with the import upgrade on", () => {
    it("starts the import on the organization when viewing its vault", async () => {
      await openImport({ importUpgrade: true, scope: organizationScope() });

      expect(router.navigate).toHaveBeenCalledWith(["/import"], {
        queryParams: { defaultOrganizationId: organizationId },
      });
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("starts the import on the shared folder too when viewing one", async () => {
      await openImport({
        importUpgrade: true,
        scope: organizationScope(sharedFolderId),
      });

      expect(router.navigate).toHaveBeenCalledWith(["/import"], {
        queryParams: { defaultOrganizationId: organizationId, defaultCollectionId: sharedFolderId },
      });
    });

    it("leaves out the collection while it is still the My items placeholder, not an id", async () => {
      await openImport({
        importUpgrade: true,
        scope: organizationScope(MY_ITEMS_ROUTE),
      });

      expect(router.navigate).toHaveBeenCalledWith(["/import"], {
        queryParams: { defaultOrganizationId: organizationId, startedFrom: "my-items" },
      });
    });

    it.each([
      [{ type: VaultScopeType.MyVault } as VaultScope, "my-vault"],
      [{ type: VaultScopeType.Trash } as VaultScope, "trash"],
      [{ type: VaultScopeType.Archive } as VaultScope, "archive"],
      [{ type: VaultScopeType.Folder, folderId: sharedFolderId } as VaultScope, sharedFolderId],
    ])(
      "starts the import from the personal page %j so it ends there",
      async (scope, startedFrom) => {
        await openImport({ importUpgrade: true, scope });

        expect(router.navigate).toHaveBeenCalledWith(["/import"], { queryParams: { startedFrom } });
      },
    );

    it("passes no scope when viewing all items", async () => {
      await openImport({ importUpgrade: true, scope: ALL_ITEMS_SCOPE });

      expect(router.navigate).toHaveBeenCalledWith(["/import"]);
    });
  });

  describe("with the import upgrade off", () => {
    it("opens the legacy import dialog on the organization and shared folder", async () => {
      await openImport({
        importUpgrade: false,
        scope: organizationScope(sharedFolderId),
      });

      expect(dialogService.open).toHaveBeenCalledWith(ImportDesktopComponent, {
        data: { defaultOrganizationId: organizationId, defaultCollectionId: sharedFolderId },
      });
      expect(router.navigate).not.toHaveBeenCalled();
    });
  });
});

// `openDeepLinkedCipher` uses only the cipher service and `viewCipher`, so it is run on the
// component's prototype with just those.
describe("VaultComponent openDeepLinkedCipher", () => {
  const userId = "a7c1e2b3-4d5e-4f60-8a9b-0c1d2e3f4a5b" as UserId;
  const cipherId = "1d2e3f4a-5b6c-4d7e-8f90-a1b2c3d4e5f6";
  const cipherService = mock<CipherService>();
  const viewCipher = jest.fn();
  let listViews$: BehaviorSubject<CipherView[] | null>;

  const openDeepLinkedCipher = (id: string) => {
    const component = Object.assign(Object.create(VaultComponent.prototype), {
      cipherService,
      viewCipher,
    }) as unknown as { openDeepLinkedCipher(userId: UserId, id: string): Promise<void> };
    return component.openDeepLinkedCipher(userId, id);
  };

  const viewOf = (id: string) => Object.assign(new CipherView(), { id });

  beforeEach(() => {
    jest.clearAllMocks();
    listViews$ = new BehaviorSubject<CipherView[] | null>([viewOf(cipherId)]);
    cipherService.cipherListViews$.mockReturnValue(listViews$);
  });

  it("decrypts and opens a cipher that is in the list", async () => {
    const cipher = viewOf(cipherId);
    cipherService.decryptByIds.mockResolvedValue([cipher]);

    await openDeepLinkedCipher(cipherId);

    expect(cipherService.decryptByIds).toHaveBeenCalledWith(userId, [cipherId]);
    expect(viewCipher).toHaveBeenCalledWith(cipher);
  });

  it("waits for the list to load before looking up the cipher", async () => {
    listViews$.next(null);
    cipherService.decryptByIds.mockResolvedValue([viewOf(cipherId)]);

    const opened = openDeepLinkedCipher(cipherId);
    listViews$.next([viewOf(cipherId)]);
    await opened;

    expect(viewCipher).toHaveBeenCalled();
  });

  it("neither decrypts nor opens a cipher that is not in the list", async () => {
    await openDeepLinkedCipher("4f5a6b7c-8d9e-4a0b-9c1d-2e3f4a5b6c7d");

    expect(cipherService.decryptByIds).not.toHaveBeenCalled();
    expect(viewCipher).not.toHaveBeenCalled();
  });

  it("does not open anything when the cipher fails to decrypt", async () => {
    cipherService.decryptByIds.mockResolvedValue([]);

    await openDeepLinkedCipher(cipherId);

    expect(viewCipher).not.toHaveBeenCalled();
  });
});
