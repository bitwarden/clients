import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Observable } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { StateProvider } from "@bitwarden/common/platform/state";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";

import { NO_FOLDER } from "../utils/vault-filter-predicates";

import { PinnedSharedFoldersService } from "./pinned-shared-folders.service";
import { VaultNavTreeService } from "./vault-nav-tree.service";

const userId = Utils.newGuid() as UserId;
const otherUserId = Utils.newGuid() as UserId;
const orgA = "org-a" as OrganizationId;
const orgB = "org-b" as OrganizationId;

const folder = (id: string, name: string) => Object.assign(new FolderView(), { id, name });

const cipher = (id: string, props: Partial<CipherView> = {}) =>
  Object.assign(new CipherView(), { id, collectionIds: [], ...props });

const collection = (id: string, name: string, organizationId: OrganizationId) =>
  new CollectionView({ id: id as CollectionId, organizationId, name });

describe("VaultNavTreeService", () => {
  let service: VaultNavTreeService;
  let cipherService: MockProxy<CipherService>;
  let folderService: MockProxy<FolderService>;
  let collectionService: MockProxy<CollectionService>;
  let configService: MockProxy<ConfigService>;
  let ciphers$: BehaviorSubject<CipherViewLike[]>;
  let folders$: BehaviorSubject<FolderView[]>;
  let collections$: BehaviorSubject<CollectionView[]>;
  let flag$: BehaviorSubject<boolean>;

  beforeEach(() => {
    ciphers$ = new BehaviorSubject<CipherViewLike[]>([]);
    folders$ = new BehaviorSubject<FolderView[]>([]);
    collections$ = new BehaviorSubject<CollectionView[]>([]);
    flag$ = new BehaviorSubject(false);

    cipherService = mock<CipherService>();
    cipherService.cipherListViews$.mockReturnValue(ciphers$ as Observable<any>);
    folderService = mock<FolderService>();
    folderService.folderViews$.mockReturnValue(folders$);
    collectionService = mock<CollectionService>();
    collectionService.decryptedCollections$.mockReturnValue(collections$ as Observable<any>);
    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(flag$ as Observable<any>);
    const i18nService = mock<I18nService>();
    i18nService.collator = new Intl.Collator("en");
    i18nService.t.mockImplementation((key: string) => key);

    const accountService = mockAccountServiceWith(userId);
    TestBed.configureTestingModule({
      providers: [
        VaultNavTreeService,
        { provide: CipherService, useValue: cipherService },
        { provide: FolderService, useValue: folderService },
        { provide: CollectionService, useValue: collectionService },
        { provide: I18nService, useValue: i18nService },
        { provide: ConfigService, useValue: configService },
        { provide: StateProvider, useValue: new FakeStateProvider(accountService) },
        { provide: AccountService, useValue: accountService },
      ],
    });
    service = TestBed.inject(VaultNavTreeService);
  });

  describe("enabled", () => {
    it("is false until the flag resolves, then follows it in both states", () => {
      expect(configService.getFeatureFlag$).toHaveBeenCalledWith(FeatureFlag.PM49761_VaultNavTree);
      expect(service.enabled()).toBe(false);

      flag$.next(true);
      expect(service.enabled()).toBe(true);

      flag$.next(false);
      expect(service.enabled()).toBe(false);
    });
  });

  describe("folderTree$", () => {
    it("emits no nodes when the account has no folders", async () => {
      ciphers$.next([cipher("1")]);

      expect(await firstValueFrom(service.folderTree$(userId))).toEqual([]);
    });

    it("waits for the items instead of throwing while the list views are still null", () => {
      const loading$ = new BehaviorSubject<CipherViewLike[] | null>(null);
      cipherService.cipherListViews$.mockReturnValue(loading$ as Observable<any>);
      folders$.next([folder("f1", "Work")]);
      const emissions = new Array<unknown>();
      const errors = new Array<unknown>();

      const sub = service.folderTree$(userId).subscribe({
        next: (nodes) => {
          emissions.push(nodes);
        },
        error: (error: unknown) => {
          errors.push(error);
        },
      });
      expect(emissions).toEqual([]);

      loading$.next([cipher("1")]);
      sub.unsubscribe();

      expect(errors).toEqual([]);
      expect(emissions).toHaveLength(1);
    });

    it("nests folders and ends with No folder, counting items across vaults", async () => {
      folders$.next([folder("f1", "Work"), folder("f2", "Work/Clients")]);
      ciphers$.next([
        cipher("1", { folderId: "f2" }),
        cipher("2", { folderId: "f1", organizationId: orgA }),
        cipher("3"),
      ]);

      const nodes = await firstValueFrom(service.folderTree$(userId));

      expect(nodes.map((n) => n.id)).toEqual(["f1", NO_FOLDER]);
      expect(nodes[0].count).toBe(2);
      expect(nodes[0].children![0]).toMatchObject({ id: "f2", count: 1 });
      expect(nodes[1].count).toBe(1);
    });

    it("does not re-emit when a cipher changes but no count does, and does when a count does", () => {
      folders$.next([folder("f1", "Work")]);
      ciphers$.next([cipher("1", { folderId: "f1" })]);
      const emissions = new Array<unknown>();
      const subscription = service.folderTree$(userId).subscribe((nodes) => emissions.push(nodes));
      expect(emissions).toHaveLength(1);

      ciphers$.next([cipher("1", { folderId: "f1", name: "renamed" })]);
      expect(emissions).toHaveLength(1);

      ciphers$.next([cipher("1", { folderId: "f1" }), cipher("2", { folderId: "f1" })]);
      expect(emissions).toHaveLength(2);

      subscription.unsubscribe();
    });
  });

  describe("sharedFolderTree$", () => {
    it("only holds the organization's folders and counts its items", async () => {
      collections$.next([
        collection("c1", "Eng", orgA),
        collection("c2", "Eng/Platform", orgA),
        collection("x1", "Ops", orgB),
      ]);
      ciphers$.next([
        cipher("1", { organizationId: orgA, collectionIds: ["c1", "c2"] }),
        cipher("2", { organizationId: orgB, collectionIds: ["x1"] }),
      ]);

      const nodes = await firstValueFrom(service.sharedFolderTree$(userId, orgA));

      expect(nodes.map((n) => n.id)).toEqual(["c1"]);
      expect(nodes[0].count).toBe(1);
      expect(nodes[0].children![0].id).toBe("c2");
    });

    it("leads with a Pinned group holding the pinned folders", async () => {
      collections$.next([collection("c1", "Eng", orgA), collection("c2", "Eng/Platform", orgA)]);
      await TestBed.inject(PinnedSharedFoldersService).pin(userId, "c2" as CollectionId);

      const nodes = await firstValueFrom(service.sharedFolderTree$(userId, orgA));

      expect(nodes.map((n) => n.id)).toEqual(["pinned", "c1"]);
      expect(nodes[0].children!.map((n) => n.id)).toEqual(["pinned:c2"]);
    });

    it("scans the items once for every organization's tree", () => {
      const first = service.sharedFolderTree$(userId, orgA).subscribe();
      const second = service.sharedFolderTree$(userId, orgB).subscribe();

      expect(cipherService.cipherListViews$).toHaveBeenCalledTimes(1);
      first.unsubscribe();
      second.unsubscribe();
    });

    it("emits no nodes when the organization has none", async () => {
      collections$.next([collection("x1", "Ops", orgB)]);

      expect(await firstValueFrom(service.sharedFolderTree$(userId, orgA))).toEqual([]);
    });

    it("does not re-emit for a change in another organization, and does when a count changes", () => {
      collections$.next([collection("c1", "Eng", orgA)]);
      ciphers$.next([cipher("1", { organizationId: orgA, collectionIds: ["c1"] })]);
      const emissions = new Array<unknown>();
      const subscription = service
        .sharedFolderTree$(userId, orgA)
        .subscribe((nodes) => emissions.push(nodes));
      expect(emissions).toHaveLength(1);

      ciphers$.next([
        cipher("1", { organizationId: orgA, collectionIds: ["c1"] }),
        cipher("2", { organizationId: orgB, collectionIds: ["x1"] }),
      ]);
      expect(emissions).toHaveLength(1);

      ciphers$.next([
        cipher("1", { organizationId: orgA, collectionIds: ["c1"] }),
        cipher("3", { organizationId: orgA, collectionIds: ["c1"] }),
      ]);
      expect(emissions).toHaveLength(2);

      subscription.unsubscribe();
    });
  });

  describe("expanded ids", () => {
    it("defaults to none expanded", async () => {
      expect(await firstValueFrom(service.expandedIds$(userId))).toEqual([]);
    });

    it("round-trips per user", async () => {
      await service.setExpandedIds(userId, ["a", "b"]);

      expect(await firstValueFrom(service.expandedIds$(userId))).toEqual(["a", "b"]);
      expect(await firstValueFrom(service.expandedIds$(otherUserId))).toEqual([]);
    });

    it("removes duplicates", async () => {
      await service.setExpandedIds(userId, ["a", "b", "a"]);

      expect(await firstValueFrom(service.expandedIds$(userId))).toEqual(["a", "b"]);
    });

    it("keeps the latest 500 ids", async () => {
      const ids = Array.from({ length: 510 }, (_, i) => `id-${i}`);

      await service.setExpandedIds(userId, ids);

      const stored = await firstValueFrom(service.expandedIds$(userId));
      expect(stored).toHaveLength(500);
      expect(stored[0]).toBe("id-10");
      expect(stored[499]).toBe("id-509");
    });

    it("clears when set to empty", async () => {
      await service.setExpandedIds(userId, ["a"]);
      await service.setExpandedIds(userId, []);

      expect(await firstValueFrom(service.expandedIds$(userId))).toEqual([]);
    });
  });
});
