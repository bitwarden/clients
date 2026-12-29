import { ChangeDetectionStrategy, Component, input, signal, Type } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { CollectionId, UserId } from "@bitwarden/common/types/guid";
import {
  HoverRevealDirective,
  NavigationModule,
  PopoverAnchorForDirective,
  SideNavService,
  ToastService,
} from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";

import {
  VaultNavItemType,
  VaultNavItemViewModel,
  VaultsNavViewModel,
} from "../../models/vault-nav-view-model";
import { PinnedSharedFoldersService } from "../../services/pinned-shared-folders.service";
import { VaultNavTreeNode } from "../../services/vault-nav-tree-nodes";
import { VaultNavTreeService } from "../../services/vault-nav-tree.service";
import { VaultNavService } from "../../services/vault-nav.service";
import {
  VAULT_NAV_ORGANIZATION_OPTIONS,
  VaultNavOrganizationOptions,
} from "../../tokens/vault-nav-organization-options.token";
import { CoachmarkStepId } from "../coachmark/coachmark-step";
import { CoachmarkService } from "../coachmark/coachmark.service";
import {
  VaultNavTreeComponent,
  VaultNavTreeSource,
} from "../vault-nav-tree/vault-nav-tree.component";

import { VaultNavSectionComponent } from "./vault-nav-section.component";

@Component({
  selector: "vault-nav-tree",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubVaultNavTreeComponent {
  readonly source = input.required<VaultNavTreeSource>();
}

const userId = "user-id" as UserId;

const personalItem: VaultNavItemViewModel = {
  id: userId,
  label: "My vault",
  color: "coral",
  icon: "bwi-user",
  type: VaultNavItemType.Personal,
  enabled: true,
};

const orgA: VaultNavItemViewModel = {
  id: "org-a",
  label: "Acme corporation",
  icon: "bwi-business",
  type: VaultNavItemType.Organization,
  enabled: true,
};

const family: VaultNavItemViewModel = {
  id: "org-b",
  label: "Smith family",
  icon: "bwi-family",
  type: VaultNavItemType.Family,
  enabled: true,
};

const personalOnly: VaultsNavViewModel = {
  vaults: [personalItem],
  organizationDataOwnership: false,
};

const withOrgs: VaultsNavViewModel = {
  vaults: [personalItem, orgA, family],
  organizationDataOwnership: false,
};

const orgDataOwnership: VaultsNavViewModel = {
  vaults: [{ ...orgA, defaultUserCollectionId: "col-a" as CollectionId }],
  organizationDataOwnership: true,
};

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class DummyComponent {}

@Component({
  selector: "stub-organization-options",
  template: "{{ organizationId() }}",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubOrganizationOptionsComponent {
  readonly organizationId = input.required<string>();
}

/** The vault routes the nav links to, and the pages nested under them that it stands in for. */
const routes = [
  { path: "folders", component: DummyComponent },
  { path: "folders/:folderId", component: DummyComponent },
  { path: "vault", component: DummyComponent },
  { path: "vault/:vaultId", component: DummyComponent },
  { path: "vault/:vaultId/my-items", component: DummyComponent },
  { path: "vault/:vaultId/shared-folders", component: DummyComponent },
  { path: "vault/:vaultId/shared-folders/:collectionId", component: DummyComponent },
];

global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

describe("VaultNavSectionComponent", () => {
  let fixture: ComponentFixture<VaultNavSectionComponent>;

  const viewModel$ = new BehaviorSubject<VaultsNavViewModel>(personalOnly);
  const pinnedIds$ = new BehaviorSubject<CollectionId[]>([]);
  const collections$ = new BehaviorSubject<CollectionView[]>([]);
  const vaultNavService = mock<VaultNavService>();
  const i18nService = mock<I18nService>();
  const accountService = mock<AccountService>();
  const treeEnabled = signal(false);
  const folderTree$ = new BehaviorSubject<VaultNavTreeNode[]>([]);
  // Read once when the nav is created, so a describe sets it in `beforeAll`.
  let organizationOptions: Type<VaultNavOrganizationOptions> | null = null;

  /** Trimmed first-line text of every rendered nav item, group, and section, in document order. */
  const navText = () =>
    Array.from(
      fixture.nativeElement.querySelectorAll("bit-nav-item, bit-nav-group, bit-nav-section"),
    ).map((el) => {
      const element = el as HTMLElement;
      if (element.tagName.toLowerCase() === "bit-nav-section") {
        return element.querySelector("[id^='bit-nav-section-']")?.textContent?.trim();
      }
      return element.textContent?.trim().split("\n")[0].trim();
    });

  const expandGroup = (label: string) => {
    const group = fixture.debugElement
      .queryAll(By.css("bit-nav-group"))
      .find((el) => el.componentInstance.text() === label);
    group.componentInstance.open.set(true);
    fixture.detectChanges();
    return group.nativeElement as HTMLElement;
  };

  const navItem = (root: HTMLElement, text: string) =>
    Array.from(root.querySelectorAll("bit-nav-item")).find((el) =>
      (el as HTMLElement).textContent?.includes(text),
    ) as HTMLElement;

  const navItemHref = (root: HTMLElement, text: string) =>
    navItem(root, text).querySelector("a")?.getAttribute("href");

  const clickNavItem = async (root: HTMLElement, text: string) => {
    navItem(root, text)
      .querySelector("a")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
  };

  /**
   * Whether the nav item labelled `text` is marked as the page in view. `routerLinkActive` writes
   * `aria-current="false"` rather than dropping the attribute, so this checks the token's value.
   */
  const navItemIsCurrent = (root: HTMLElement, text: string) =>
    navItem(root, text).querySelector("a")?.getAttribute("aria-current") === "page";

  const navItemIsLit = (root: HTMLElement, text: string) =>
    navItem(root, text).querySelector(".tw-font-semibold") != null;

  const navigateTo = async (url: string) => {
    await TestBed.inject(Router).navigateByUrl(url);
    fixture.detectChanges();
  };

  const activeStepId = signal<CoachmarkStepId | null>(null);
  const coachmarkService = {
    isStepActive: (stepId: CoachmarkStepId) => activeStepId() === stepId,
    isRunning: () => activeStepId() !== null,
    getStepPosition: () => "right-center",
    getStepTitle: () => "",
    getStepDescription: () => "",
    getStepLearnMoreUrl: (): string | undefined => undefined,
    currentStepNumber: () => 1,
    totalSteps: () => 1,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    activeStepId.set(null);
    viewModel$.next(personalOnly);
    pinnedIds$.next([]);
    collections$.next([]);
    treeEnabled.set(false);
    folderTree$.next([]);

    i18nService.t.mockImplementation((key: string) => key);
    vaultNavService.viewModel$.mockReturnValue(viewModel$);
    accountService.activeAccount$ = of({ id: userId } as Account);

    await TestBed.configureTestingModule({
      imports: [VaultNavSectionComponent, NavigationModule],
      providers: [
        { provide: VaultNavService, useValue: vaultNavService },
        { provide: AccountService, useValue: accountService },
        { provide: I18nService, useValue: i18nService },
        { provide: VAULT_NAV_ORGANIZATION_OPTIONS, useFactory: () => organizationOptions },
        { provide: CoachmarkService, useValue: coachmarkService },
        {
          provide: VaultNavTreeService,
          useValue: {
            enabled: treeEnabled,
            folderTree$: () => folderTree$,
            sharedFolderTree$: () => of([]),
          },
        },
        { provide: ToastService, useValue: mock<ToastService>() },
        {
          provide: OrganizationService,
          useValue: mock<OrganizationService>({ organizations$: () => of([]) }),
        },
        {
          provide: CollectionService,
          useValue: mock<CollectionService>({ decryptedCollections$: () => collections$ }),
        },
        {
          // Nothing pinned by default and the hint dismissed, so the Pinned section stays out of
          // the tests that do not pin a folder.
          provide: PinnedSharedFoldersService,
          useValue: mock<PinnedSharedFoldersService>({
            pinnedIds$: () => pinnedIds$,
            emptyStateDismissed$: () => of(true),
            activePinnedIds: signal([]),
          }),
        },
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
        provideRouter(routes),
      ],
    })
      .overrideComponent(VaultNavSectionComponent, {
        remove: { imports: [VaultNavTreeComponent] },
        add: { imports: [StubVaultNavTreeComponent] },
      })
      .compileComponents();

    // Expanded so nav items render their text; push mode stops navigation closing it as an overlay.
    const sideNavService = TestBed.inject(SideNavService);
    sideNavService.open.set(true);
    sideNavService.isPushMode.set(true);

    fixture = TestBed.createComponent(VaultNavSectionComponent);
    fixture.detectChanges();
  });

  describe("a single personal vault", () => {
    it("renders My vault as a plain item with no All items or Vaults header", () => {
      const text = navText();

      expect(text).toContain("My vault");
      expect(text).not.toContain("allItems");
      expect(text).not.toContain("vaults");
      // The personal vault has no collections, so nothing to list.
      expect(text).not.toContain("sharedFolders");
    });

    it("links the lone vault to the unscoped vault, matching it exactly", () => {
      expect(navItemHref(fixture.nativeElement, "My vault")).toBe("/vault");

      const loneVault = fixture.debugElement
        .queryAll(By.css("bit-nav-item"))
        .find((el) => el.componentInstance.text() === "My vault");

      // A subset match would leave it lit on the Trash and Archive routes nested beneath /vault.
      expect(loneVault.componentInstance.routerLinkActiveOptions().paths).toBe("exact");
    });
  });

  describe("account with organization vaults", () => {
    beforeEach(() => {
      viewModel$.next(withOrgs);
      fixture.detectChanges();
    });

    it("renders All items above a Vaults section listing every vault in order", () => {
      const text = navText();

      expect(text).toContain("allItems");
      expect(text.indexOf("allItems")).toBeLessThan(text.indexOf("vaults"));

      const vaultsSection = fixture.debugElement
        .queryAll(By.css("bit-nav-section"))
        .find((el) => el.componentInstance.label() === "vaults");
      const vaultLabels = vaultsSection
        .queryAll(By.css("bit-nav-group"))
        .map((el) => el.componentInstance.text());

      expect(vaultLabels).toEqual(["Acme corporation", "Smith family"]);
      expect(text).toContain("My vault");
      expect(text.indexOf("My vault")).toBeLessThan(text.indexOf("Acme corporation"));
    });

    it("links My vault to its own route", () => {
      expect(navItemHref(fixture.nativeElement, "My vault")).toBe("/vault/my-vault");
    });

    it("links All items to the unscoped vault, matching it exactly", () => {
      expect(navItemHref(fixture.nativeElement, "allItems")).toBe("/vault");

      const allItems = fixture.debugElement
        .queryAll(By.css("bit-nav-item"))
        .find((el) => el.componentInstance.text() === "allItems");

      // A subset match would leave All items lit alongside whichever vault is scoped.
      expect(allItems.componentInstance.routerLinkActiveOptions().paths).toBe("exact");
    });

    it("links each organization vault to its own route", () => {
      const group = expandGroup("Acme corporation");

      expect(navItemHref(group, "allVaultItems")).toBe("/vault/org-a");
    });

    it("links each organization vault's shared folders beneath its own route", () => {
      const group = expandGroup("Acme corporation");

      expect(navItemHref(group, "sharedFolders")).toBe("/vault/org-a/shared-folders");
    });

    it("lights only All vault items on the vault's own route", async () => {
      await navigateTo("/vault/org-a");
      const group = expandGroup("Acme corporation");

      expect(navItemIsCurrent(group, "allVaultItems")).toBe(true);
      expect(navItemIsLit(group, "sharedFolders")).toBe(false);
    });

    it("lights only Shared folders on the shared folders route", async () => {
      await navigateTo("/vault/org-a/shared-folders");
      const group = expandGroup("Acme corporation");

      expect(navItemIsCurrent(group, "sharedFolders")).toBe(true);
      // The route nests under the vault's own, so the default subset match would light this too.
      expect(navItemIsCurrent(group, "allVaultItems")).toBe(false);
      expect(navItemIsLit(group, "allVaultItems")).toBe(false);
    });

    it("lights Shared folders on a shared folder drill-in", async () => {
      // The drill-in nests under the shared folders list and has no nav entry of its own — the
      // list it was reached from stands in for it.
      await navigateTo("/vault/org-a/shared-folders/22222222-2222-4222-8222-222222222222");
      const group = expandGroup("Acme corporation");

      expect(navItemIsLit(group, "sharedFolders")).toBe(true);
      expect(navItemIsLit(group, "allVaultItems")).toBe(false);
      expect(navItemIsCurrent(group, "allVaultItems")).toBe(false);
    });

    it("leaves All vault items unlit on the My items route", async () => {
      // My items sits beside All vault items, not beneath it, so the exact match keeps them apart.
      await navigateTo("/vault/org-a/my-items");
      const group = expandGroup("Acme corporation");

      expect(navItemIsLit(group, "allVaultItems")).toBe(false);
      expect(navItemIsCurrent(group, "allVaultItems")).toBe(false);
      expect(navItemIsLit(group, "sharedFolders")).toBe(false);
    });

    it("lights Shared folders under only the organization whose route is active", async () => {
      await navigateTo("/vault/org-a/shared-folders");
      const family = expandGroup("Smith family");

      expect(navItemIsCurrent(family, "sharedFolders")).toBe(false);
      expect(navItemIsLit(family, "sharedFolders")).toBe(false);
      expect(navItemIsCurrent(family, "allVaultItems")).toBe(false);
    });

    it("leaves Shared folders unlit under another organization on a drill-in", async () => {
      await navigateTo("/vault/org-a/shared-folders/22222222-2222-4222-8222-222222222222");
      const family = expandGroup("Smith family");

      expect(navItemIsLit(family, "sharedFolders")).toBe(false);
      expect(navItemIsLit(family, "allVaultItems")).toBe(false);
    });
  });

  describe("a pinned shared folder", () => {
    const pinnedId = "22222222-2222-4222-8222-222222222222" as CollectionId;
    const otherId = "33333333-3333-4333-8333-333333333333" as CollectionId;

    beforeEach(() => {
      viewModel$.next(withOrgs);
      pinnedIds$.next([pinnedId]);
      collections$.next([
        new CollectionView({ id: pinnedId, organizationId: "org-a" as any, name: "Pinned one" }),
        new CollectionView({ id: otherId, organizationId: "org-a" as any, name: "Other" }),
      ]);
      fixture.detectChanges();
    });

    it("lights the pinned folder and leaves Shared folders unlit while it is in view", async () => {
      await navigateTo(`/vault/org-a/shared-folders/${pinnedId}`);
      const group = expandGroup("Acme corporation");

      expect(navItemIsLit(group, "Pinned one")).toBe(true);
      expect(navItemIsLit(group, "sharedFolders")).toBe(false);
    });

    it("keeps a pinned folder with nested folders lit while its group is open", async () => {
      const childId = "44444444-4444-4444-8444-444444444444" as CollectionId;
      collections$.next([
        new CollectionView({ id: pinnedId, organizationId: "org-a" as any, name: "Pinned one" }),
        new CollectionView({
          id: childId,
          organizationId: "org-a" as any,
          name: "Pinned one/Child",
        }),
      ]);
      await navigateTo(`/vault/org-a/shared-folders/${pinnedId}`);
      const group = expandGroup("Acme corporation");
      const folder = fixture.debugElement
        .queryAll(By.css("bit-nav-group"))
        .find((el) => el.componentInstance.text() === "Pinned one");
      folder.componentInstance.open.set(true);
      fixture.detectChanges();

      expect(navItemIsLit(group, "Pinned one")).toBe(true);
      expect(navItemIsLit(group, "sharedFolders")).toBe(false);
    });

    it("still lights Shared folders on a folder that is not pinned", async () => {
      await navigateTo(`/vault/org-a/shared-folders/${otherId}`);
      const group = expandGroup("Acme corporation");

      expect(navItemIsLit(group, "sharedFolders")).toBe(true);
    });

    it("lights Shared folders on its own page", async () => {
      await navigateTo("/vault/org-a/shared-folders");
      const group = expandGroup("Acme corporation");

      expect(navItemIsLit(group, "sharedFolders")).toBe(true);
    });
  });

  describe("the folder tree flag", () => {
    const treeSources = () =>
      fixture.debugElement
        .queryAll(By.directive(StubVaultNavTreeComponent))
        .map((el) => (el.componentInstance as StubVaultNavTreeComponent).source());

    beforeEach(() => {
      pinnedIds$.next(["22222222-2222-4222-8222-222222222222" as CollectionId]);
      collections$.next([
        new CollectionView({
          id: "22222222-2222-4222-8222-222222222222" as CollectionId,
          organizationId: "org-a" as any,
          name: "Pinned one",
        }),
      ]);
      viewModel$.next(withOrgs);
    });

    test.each([false, true])("renders the pinned section only when the tree is off (%s)", (on) => {
      treeEnabled.set(on);
      fixture.detectChanges();
      expandGroup("Acme corporation");

      expect(fixture.nativeElement.querySelectorAll("vault-pinned-nav").length > 0).toBe(!on);
      expect(treeSources().length > 0).toBe(on);
      expect(navText().includes("folders")).toBe(on);
    });

    it("leaves a deleted folder's page even though no tree is mounted", async () => {
      folderTree$.next([{ id: "b", label: "b" }]);
      await navigateTo("/folders/b");
      treeEnabled.set(true);
      fixture.detectChanges();
      fixture.debugElement
        .queryAll(By.css("bit-nav-group"))
        .find((el) => el.componentInstance.text() === "myFolders")!
        .componentInstance.open.set(false);
      fixture.detectChanges();
      expect(treeSources()).toEqual([]);

      folderTree$.next([]);
      await fixture.whenStable();

      expect(TestBed.inject(Router).url).toBe("/folders");
    });

    it("renders the folders section after All items and before the vaults", () => {
      treeEnabled.set(true);
      fixture.detectChanges();

      const text = navText();
      expect(text.indexOf("allItems")).toBeLessThan(text.indexOf("folders"));
      expect(text.indexOf("folders")).toBeLessThan(text.indexOf("vaults"));
    });

    it("renders one shared folders tree per organization beside the folders tree", () => {
      treeEnabled.set(true);
      fixture.detectChanges();
      expandGroup("myFolders");
      expandGroup("Acme corporation");
      expandGroup("Smith family");

      const sources = treeSources();
      expect(sources[0]).toEqual({ type: "folders" });
      expect(sources.slice(1)).toEqual(
        withOrgs.vaults
          .filter((vault) => vault.type !== VaultNavItemType.Personal)
          .map((vault) => ({
            type: "sharedFolders",
            organizationId: vault.id,
            organizationName: vault.label,
          })),
      );
    });

    describe("with the side nav collapsed", () => {
      const sideNav = () => TestBed.inject(SideNavService);
      const orgSources = () => treeSources().filter((source) => source.type === "sharedFolders");

      beforeEach(() => {
        treeEnabled.set(true);
      });

      it("renders each organization's shared folder tree outside the hidden group", () => {
        sideNav().open.set(false);
        fixture.detectChanges();

        expect(treeSources()[0]).toEqual({ type: "folders" });
        expect(orgSources().map((source) => source.organizationId)).toEqual(
          withOrgs.vaults.filter((v) => v.type !== VaultNavItemType.Personal).map((v) => v.id),
        );
        // Not nested in a nav group, which is not rendering its content.
        for (const el of fixture.debugElement.queryAll(By.directive(StubVaultNavTreeComponent))) {
          expect(el.nativeElement.closest("[role='group'][aria-label]")).toBeNull();
        }
      });

      it("renders each shared folder tree once when expanded, inside its group", () => {
        sideNav().open.set(true);
        fixture.detectChanges();
        expandGroup("Acme corporation");
        expandGroup("Smith family");

        expect(orgSources()).toHaveLength(2);
      });

      it("creates a shared folder tree only once its group is open", () => {
        sideNav().open.set(true);
        fixture.detectChanges();
        expect(orgSources()).toHaveLength(0);

        expandGroup("Acme corporation");

        expect(orgSources().map((source) => source.organizationName)).toEqual(["Acme corporation"]);
      });

      it("places the tree directly after Shared folders in its group, with no wrapper", () => {
        sideNav().open.set(true);
        fixture.detectChanges();
        expandGroup("Acme corporation");

        const tree = fixture.debugElement
          .queryAll(By.directive(StubVaultNavTreeComponent))
          .find((el) => el.componentInstance.source().type === "sharedFolders")!;
        const sibling = tree.nativeElement.previousElementSibling as HTMLElement;

        expect(sibling.tagName.toLowerCase()).toBe("bit-nav-item");
        expect(sibling.textContent).toContain("sharedFolders");
        expect(tree.nativeElement.parentElement.getAttribute("role")).toBe("group");
      });
    });

    it("lights Shared folders only on its own page, leaving the tree to light a drill-in", async () => {
      treeEnabled.set(true);
      await navigateTo("/vault/org-a/shared-folders/22222222-2222-4222-8222-222222222222");
      const group = expandGroup("Acme corporation");
      expect(navItemIsLit(group, "sharedFolders")).toBe(false);

      await navigateTo("/vault/org-a/shared-folders");
      expect(navItemIsLit(group, "sharedFolders")).toBe(true);
    });

    describe("the Folders group", () => {
      const foldersGroup = () =>
        fixture.debugElement
          .queryAll(By.css("bit-nav-group"))
          .find((el) => el.componentInstance.text() === "myFolders")!;
      const foldersTree = () =>
        fixture.debugElement
          .queryAll(By.directive(StubVaultNavTreeComponent))
          .filter((el) => el.componentInstance.source().type === "folders");

      beforeEach(() => {
        treeEnabled.set(true);
        fixture.detectChanges();
      });

      it("is a nav group with a plain folder icon, under the Folders section heading", () => {
        const group = foldersGroup();

        expect(group).toBeDefined();
        expect(group.componentInstance.icon()).toBe("bwi-folder");
        expect(group.nativeElement.querySelector("bit-icon-tile")).toBeNull();
        const section = group.nativeElement.closest("bit-nav-section");
        expect(section).not.toBeNull();
        expect(section.textContent).toContain("folders");
      });

      it("starts collapsed, so the tree is not rendered inside it", () => {
        expect(foldersGroup().componentInstance.open()).toBe(false);
        expect(foldersTree()).toHaveLength(0);
      });

      it("renders the tree once, inside the group, when expanded", () => {
        const group = expandGroup("myFolders");

        expect(foldersTree()).toHaveLength(1);
        expect(group.contains(foldersTree()[0].nativeElement)).toBe(true);
        expect(foldersTree()[0].nativeElement.closest("[role='group']")).not.toBeNull();
      });

      it("goes to the My folders page when its row is clicked", async () => {
        foldersGroup().componentInstance.mainContentClicked.emit();
        await fixture.whenStable();

        expect(TestBed.inject(Router).url).toBe("/folders");
      });

      it("does not navigate again when My folders is already the page in view", async () => {
        await navigateTo("/folders");
        const navigate = jest.spyOn(TestBed.inject(Router), "navigateByUrl");

        foldersGroup().componentInstance.mainContentClicked.emit();
        await fixture.whenStable();

        expect(navigate).not.toHaveBeenCalled();
      });

      it("opens itself when the page in view is a folder", async () => {
        await navigateTo("/folders/11111111-1111-4111-8111-111111111111");
        fixture.detectChanges();

        expect(foldersGroup().componentInstance.open()).toBe(true);
        expect(foldersTree()).toHaveLength(1);
      });

      it("renders the tree once, after the group, when the side nav is collapsed", () => {
        TestBed.inject(SideNavService).open.set(false);
        fixture.detectChanges();

        expect(foldersTree()).toHaveLength(1);
        const tree = foldersTree()[0].nativeElement as HTMLElement;
        expect(foldersGroup().nativeElement.contains(tree)).toBe(false);
        expect(tree.previousElementSibling).toBe(foldersGroup().nativeElement);
        expect(tree.closest("bit-nav-section")).not.toBeNull();
      });
    });

    it("renders the folders section after the lone vault of a personal-only account", () => {
      viewModel$.next(personalOnly);
      treeEnabled.set(true);
      fixture.detectChanges();

      const text = navText();
      expect(text.indexOf("My vault")).toBeLessThan(text.indexOf("folders"));
      expect(treeSources()).toEqual([]);
      expandGroup("myFolders");
      expect(treeSources()).toEqual([{ type: "folders" }]);
    });
  });

  describe("coachmark anchor", () => {
    /** Where the tour's popover is open, as `"<organization>/<element>"`. */
    const openAnchors = () =>
      fixture.debugElement
        .queryAll(By.directive(PopoverAnchorForDirective))
        .filter((el) => el.injector.get(PopoverAnchorForDirective).popoverOpen())
        .map((el) => {
          let group = el;
          while (group.parent != null && group.name !== "bit-nav-group") {
            group = group.parent;
          }
          return `${group.componentInstance.text()}/${el.name}`;
        });

    const navGroup = (label: string) =>
      fixture.debugElement
        .queryAll(By.css("bit-nav-group"))
        .find((el) => el.componentInstance.text() === label);

    beforeEach(() => {
      viewModel$.next(withOrgs);
      activeStepId.set("addItem");
      fixture.detectChanges();
    });

    it("opens the first organization's group for the whole tour", () => {
      // Groups collapse by default. See `coachmarkExpands` for why the tour needs
      // this one open for its whole run.
      expect(navGroup("Acme corporation").componentInstance.open()).toBe(true);
      expect(navGroup("Smith family").componentInstance.open()).toBe(false);
    });

    it("opens on the first organization's Shared folders entry only", () => {
      activeStepId.set("shareWithCollections");
      fixture.detectChanges();

      // One Shared folders entry per organization, and a single popover to place.
      expect(openAnchors()).toEqual(["Acme corporation/bit-nav-item"]);
    });

    it("opens on the first organization's Shared folders entry for the walkthrough step too", () => {
      activeStepId.set("sharedFolders");
      fixture.detectChanges();

      expect(openAnchors()).toEqual(["Acme corporation/bit-nav-item"]);
    });

    it("opens on the vault list wrapper when the vault list step is active", () => {
      activeStepId.set("vaultList");
      fixture.detectChanges();

      const open = fixture.debugElement
        .queryAll(By.directive(PopoverAnchorForDirective))
        .filter((el) => el.injector.get(PopoverAnchorForDirective).popoverOpen());

      expect(open.map((el) => el.name)).toEqual(["div"]);
      expect(open[0].nativeElement.textContent).toContain("Acme corporation");
    });

    it("stays closed while the step is not active", () => {
      expect(openAnchors()).toEqual([]);
    });
  });

  describe("organization data ownership", () => {
    beforeEach(() => {
      viewModel$.next(orgDataOwnership);
      fixture.detectChanges();
    });

    it("renders the org vault with no Vaults header or personal vault", () => {
      const text = navText();

      expect(text).toContain("Acme corporation");
      expect(text).not.toContain("vaults");
      expect(text).not.toContain("My vault");
      expect(text).not.toContain("allItems");
    });

    it("links My items to the organization's collection by the sentinel segment", () => {
      const group = expandGroup("Acme corporation");

      expect(navItemHref(group, "myItemsV2")).toBe("/vault/org-a/my-items");
    });

    it("omits My items for an organization with no default user collection", () => {
      viewModel$.next({ vaults: [orgA], organizationDataOwnership: true });
      fixture.detectChanges();
      const group = expandGroup("Acme corporation");

      expect(navItem(group, "myItemsV2")).toBeUndefined();
    });
  });

  describe("a suspended organization", () => {
    /** The suspended-org warning icons rendered in the nav, by the group each sits in. */
    const suspendedIconGroups = () =>
      fixture.debugElement
        .queryAll(By.css("bit-nav-group"))
        .filter(
          (group) => group.nativeElement.querySelector("bit-icon.bwi-exclamation-triangle") != null,
        )
        .map((group) => group.componentInstance.text());

    it("marks the suspended organization and leaves the enabled ones unmarked", () => {
      viewModel$.next({ ...withOrgs, vaults: [personalItem, { ...orgA, enabled: false }, family] });
      fixture.detectChanges();

      expect(suspendedIconGroups()).toEqual(["Acme corporation"]);
    });

    it("labels the icon so it is not announced as decoration", () => {
      viewModel$.next({ ...withOrgs, vaults: [personalItem, { ...orgA, enabled: false }, family] });
      fixture.detectChanges();

      const icon = fixture.nativeElement.querySelector("bit-icon.bwi-exclamation-triangle");

      expect(icon.getAttribute("aria-label")).toBe("organizationIsDisabled");
    });

    it("marks no organization when every vault is enabled", () => {
      viewModel$.next(withOrgs);
      fixture.detectChanges();

      expect(suspendedIconGroups()).toEqual([]);
    });
  });

  describe("organization options", () => {
    /** The organization id each rendered options menu received, by the group it sits in. */
    const optionsByGroup = () =>
      fixture.debugElement
        .queryAll(By.css("bit-nav-group"))
        .map((group) => [
          group.componentInstance.text(),
          group
            .query(By.directive(StubOrganizationOptionsComponent))
            ?.componentInstance.organizationId(),
        ]);

    describe("with a client menu", () => {
      beforeAll(() => {
        organizationOptions = StubOrganizationOptionsComponent;
      });

      afterAll(() => {
        organizationOptions = null;
      });

      beforeEach(() => {
        viewModel$.next(withOrgs);
        fixture.detectChanges();
      });

      it("renders one menu per organization, given that organization's id", () => {
        expect(optionsByGroup()).toEqual([
          ["Acme corporation", "org-a"],
          ["Smith family", "org-b"],
        ]);
      });

      it("renders no menu for the personal vault", () => {
        expect(
          fixture.debugElement.queryAll(By.directive(StubOrganizationOptionsComponent)),
        ).toHaveLength(2);
      });

      it("places each menu in its group's end slot, hidden until hover or focus", () => {
        const menu = fixture.debugElement.query(By.directive(StubOrganizationOptionsComponent));
        const wrapper = menu.parent;

        expect(wrapper.attributes["slot"]).toBe("end");
        expect(wrapper.injector.get(HoverRevealDirective, null)).not.toBeNull();
      });

      it("places the menu before the suspended warning, so the hidden menu leaves no gap between icons", () => {
        viewModel$.next({
          ...withOrgs,
          vaults: [personalItem, { ...orgA, enabled: false }, family],
        });
        fixture.detectChanges();

        const menu = fixture.debugElement.query(By.directive(StubOrganizationOptionsComponent))
          .parent.nativeElement as HTMLElement;
        const warning = fixture.nativeElement.querySelector("bit-icon.bwi-exclamation-triangle");

        expect(
          menu.compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      });
    });

    it("renders no menu when the client provides none", () => {
      viewModel$.next(withOrgs);
      fixture.detectChanges();

      expect(fixture.debugElement.queryAll(By.directive(HoverRevealDirective))).toHaveLength(0);
    });
  });

  describe("clicking the entry for the page in view", () => {
    // The table writes its filters and sort to the query string, so a link that dropped them would
    // reset the page the user is already looking at. PM-42525.
    const withFilters = "/vault/org-a?vault.sort=name&vault.direction=asc";

    beforeEach(() => {
      viewModel$.next(withOrgs);
      fixture.detectChanges();
    });

    it("leaves the page's query params in the URL", async () => {
      await navigateTo(withFilters);
      const group = expandGroup("Acme corporation");

      await clickNavItem(group, "allVaultItems");

      expect(TestBed.inject(Router).url).toBe(withFilters);
    });

    it("carries no query params onto another entry's page", async () => {
      await navigateTo(withFilters);

      await clickNavItem(fixture.nativeElement, "allItems");

      expect(TestBed.inject(Router).url).toBe("/vault");
    });

    it("navigates up from a drill-in rather than holding the entry's own page", async () => {
      // Shared folders is left on the default subset match so it lights on its drill-ins too; the
      // current-page test is exact, so it stays a working link from one of them.
      await navigateTo("/vault/org-a/shared-folders/22222222-2222-4222-8222-222222222222");
      const group = expandGroup("Acme corporation");

      await clickNavItem(group, "sharedFolders");

      expect(TestBed.inject(Router).url).toBe("/vault/org-a/shared-folders");
    });
  });
});
