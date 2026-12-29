import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { DialogService, SideNavService, TreeViewComponent } from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";

import { VaultNavTreeNode, VaultNavTreeNodeKind } from "../../services/vault-nav-tree-nodes";
import { VaultNavTreeService } from "../../services/vault-nav-tree.service";
import { NO_FOLDER } from "../../utils/vault-filter-predicates";

import { VaultNavTreeComponent, VaultNavTreeSource } from "./vault-nav-tree.component";

const userId = "user-id" as UserId;
const orgA = "org-a" as OrganizationId;
const orgB = "org-b" as OrganizationId;

const folderNode = (id: string, children: VaultNavTreeNode[] = []): VaultNavTreeNode => ({
  id,
  label: id,
  children,
  data: { kind: VaultNavTreeNodeKind.Folder, entityId: id },
});

const sharedNode = (id: string, organizationId: OrganizationId): VaultNavTreeNode => ({
  id,
  label: id,
  data: { kind: VaultNavTreeNodeKind.SharedFolder, entityId: id, organizationId },
});

const noFolderNode: VaultNavTreeNode = {
  id: NO_FOLDER,
  label: "No folder",
  data: { kind: VaultNavTreeNodeKind.NoFolder, entityId: NO_FOLDER },
};

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class DummyComponent {}

@Component({
  template: `<vault-nav-tree [source]="source" />`,
  imports: [VaultNavTreeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  source: VaultNavTreeSource = { type: "folders" };
}

global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

describe("VaultNavTreeComponent", () => {
  let fixture: ComponentFixture<HostComponent>;
  let router: Router;
  let sideNavService: SideNavService;

  const folders$ = new BehaviorSubject<VaultNavTreeNode[]>([]);
  const sharedFolders$ = new BehaviorSubject<VaultNavTreeNode[]>([]);
  const expandedIds$ = new BehaviorSubject<string[]>([]);
  const treeService = mock<VaultNavTreeService>();
  const dialogService = mock<DialogService>();
  const i18nService = mock<I18nService>();
  const accountService = mock<AccountService>();

  const rows = () => fixture.debugElement.queryAll(By.css("[data-testid='tree-view-row']"));
  const row = (id: string) =>
    rows().find((el) => el.nativeElement.getAttribute("data-tree-row-id") === id);
  const isSelected = (id: string) => row(id)?.nativeElement.getAttribute("aria-current") === "page";

  const navigateTo = async (url: string) => {
    await router.navigateByUrl(url);
    fixture.detectChanges();
  };

  const render = (source: VaultNavTreeSource) => {
    fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.source = source;
    fixture.detectChanges();
  };

  const click = async (id: string) => {
    row(id).nativeElement.click();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    folders$.next([folderNode("a", [folderNode("a1")]), folderNode("b"), noFolderNode]);
    sharedFolders$.next([sharedNode("c1", orgA), sharedNode("c2", orgA)]);
    expandedIds$.next([]);

    i18nService.t.mockImplementation((key: string) => key);
    accountService.activeAccount$ = of({ id: userId } as Account);
    treeService.folderTree$.mockReturnValue(folders$);
    treeService.sharedFolderTree$.mockReturnValue(sharedFolders$);
    treeService.expandedIds$.mockReturnValue(expandedIds$);
    treeService.setExpandedIds.mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: VaultNavTreeService, useValue: treeService },
        { provide: AccountService, useValue: accountService },
        { provide: I18nService, useValue: i18nService },
        { provide: DialogService, useValue: dialogService },
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
        provideRouter([
          { path: "folders", component: DummyComponent },
          { path: "folders/:folderId", component: DummyComponent },
          { path: "vault/:vaultId/shared-folders", component: DummyComponent },
          { path: "vault/:vaultId/shared-folders/:collectionId", component: DummyComponent },
        ]),
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    sideNavService = TestBed.inject(SideNavService);
    sideNavService.open.set(true);
    // Push mode stops a navigation from closing the nav as an overlay.
    sideNavService.isPushMode.set(true);
  });

  describe("the collapsed rail", () => {
    const tree = () => fixture.debugElement.query(By.directive(TreeViewComponent));

    it("is not requested while the side nav is open", () => {
      render({ type: "folders" });

      expect(tree().componentInstance.rail()).toBe(false);
    });

    it("is requested while the side nav is collapsed, and follows it", () => {
      sideNavService.open.set(false);
      render({ type: "folders" });
      expect(tree().componentInstance.rail()).toBe(true);

      sideNavService.open.set(true);
      fixture.detectChanges();
      expect(tree().componentInstance.rail()).toBe(false);
    });

    it("hides the filter and the add folder link", () => {
      folders$.next(Array.from({ length: 20 }, (_, i) => folderNode(`f${i}`)));
      sideNavService.open.set(false);
      render({ type: "folders" });

      expect(fixture.nativeElement.querySelector("input")).toBeNull();
      expect(fixture.nativeElement.querySelector("[slot='empty']")).toBeNull();
    });

    it("renders only the top-level folders as buttons, with no nested folders", () => {
      sideNavService.open.set(false);
      render({ type: "folders" });

      const buttons = fixture.debugElement.queryAll(By.css("[data-testid='tree-view-rail-item']"));
      expect(buttons).toHaveLength(3);
      expect(rows()).toHaveLength(0);
      expect(fixture.nativeElement.querySelector("[aria-haspopup]")).toBeNull();
      expect(fixture.nativeElement.textContent).not.toContain("a1");
    });

    it("navigates a folder, and No folder, when their buttons are clicked", async () => {
      sideNavService.open.set(false);
      render({ type: "folders" });
      const buttons = () =>
        fixture.debugElement.queryAll(By.css("[data-testid='tree-view-rail-item']"));

      buttons()[0].nativeElement.click();
      await fixture.whenStable();
      expect(router.url).toBe("/folders/a");

      buttons()[2].nativeElement.click();
      await fixture.whenStable();
      expect(router.url).toBe(`/folders/${NO_FOLDER}`);
    });

    it("navigates a shared folder when its button is clicked", async () => {
      sideNavService.open.set(false);
      render({ type: "sharedFolders", organizationId: orgA });

      fixture.debugElement
        .queryAll(By.css("[data-testid='tree-view-rail-item']"))[1]
        .nativeElement.click();
      await fixture.whenStable();

      expect(router.url).toBe("/vault/org-a/shared-folders/c2");
    });

    it("leaves the inert Pinned group out of the rail", () => {
      sharedFolders$.next([
        {
          id: "pinned",
          label: "Pinned",
          selectable: false,
          children: [sharedNode("pinned:c1", orgA)],
          data: { kind: VaultNavTreeNodeKind.PinnedGroup },
        },
        sharedNode("c1", orgA),
      ]);
      sideNavService.open.set(false);
      render({ type: "sharedFolders", organizationId: orgA });

      expect(
        fixture.debugElement.queryAll(By.css("[data-testid='tree-view-rail-item']")),
      ).toHaveLength(1);
    });

    it("renders nothing for a tree with no folders", () => {
      folders$.next([]);
      sideNavService.open.set(false);
      render({ type: "folders" });

      expect(tree()).toBeNull();
      expect(fixture.nativeElement.textContent.trim()).toBe("");
    });

    it("keeps the empty state with the side nav open", () => {
      folders$.next([]);
      render({ type: "folders" });

      expect(tree()).not.toBeNull();
    });
  });

  it("renders the folder tree from the service", () => {
    render({ type: "folders" });

    expect(treeService.folderTree$).toHaveBeenCalledWith(userId);
    expect(rows().map((el) => el.nativeElement.getAttribute("data-tree-row-id"))).toEqual([
      "a",
      "b",
      NO_FOLDER,
    ]);
  });

  it("renders the tree when the active account emits after the component is created", () => {
    const activeAccount$ = new Subject<Account>();
    accountService.activeAccount$ = activeAccount$;
    render({ type: "folders" });

    activeAccount$.next({ id: userId } as Account);
    fixture.detectChanges();

    expect(row("a")).toBeDefined();
  });

  it("names a shared folder tree after its organization", () => {
    i18nService.t.mockImplementation((key: string, name?: string) =>
      name == null ? key : `${key}:${name}`,
    );
    render({ type: "sharedFolders", organizationId: orgA, organizationName: "Acme" });

    expect(fixture.nativeElement.querySelector("[role='tree']").getAttribute("aria-label")).toBe(
      "sharedFoldersInParent:Acme",
    );
  });

  it("renders nothing until the tree has loaded", () => {
    treeService.folderTree$.mockReturnValue(new Subject<VaultNavTreeNode[]>());
    render({ type: "folders" });

    expect(fixture.nativeElement.querySelector("bit-tree-view")).toBeNull();
  });

  describe("selection", () => {
    test.each([
      ["a folder", "/folders/b", "b"],
      ["No folder", `/folders/${NO_FOLDER}`, NO_FOLDER],
    ])("selects %s from the URL", async (_name, url, id) => {
      await navigateTo(url);
      render({ type: "folders" });

      expect(isSelected(id)).toBe(true);
    });

    it("selects nothing on the folders list page", async () => {
      await navigateTo("/folders");
      render({ type: "folders" });

      expect(rows().some((el) => el.nativeElement.getAttribute("aria-current") === "page")).toBe(
        false,
      );
    });

    it("follows navigation", async () => {
      render({ type: "folders" });
      await navigateTo("/folders/b");

      expect(isSelected("b")).toBe(true);
    });

    it("selects a shared folder of its own organization", async () => {
      await navigateTo("/vault/org-a/shared-folders/c2");
      render({ type: "sharedFolders", organizationId: orgA });

      expect(isSelected("c2")).toBe(true);
    });

    it("leaves another organization's tree unselected", async () => {
      await navigateTo("/vault/org-a/shared-folders/c2");
      render({ type: "sharedFolders", organizationId: orgB });

      expect(isSelected("c2")).toBe(false);
    });
  });

  describe("activation", () => {
    it("navigates a folder to its page", async () => {
      render({ type: "folders" });
      await click("b");

      expect(router.url).toBe("/folders/b");
    });

    it("navigates No folder to its page", async () => {
      render({ type: "folders" });
      await click(NO_FOLDER);

      expect(router.url).toBe(`/folders/${NO_FOLDER}`);
    });

    it("navigates a shared folder to its drill-in", async () => {
      render({ type: "sharedFolders", organizationId: orgA });
      await click("c1");

      expect(router.url).toBe("/vault/org-a/shared-folders/c1");
    });

    describe("with pinned folders", () => {
      const pinnedGroup: VaultNavTreeNode = {
        id: "pinned",
        label: "Pinned",
        selectable: false,
        children: [{ ...sharedNode("pinned:c1", orgA), data: sharedNode("c1", orgA).data }],
        data: { kind: VaultNavTreeNodeKind.PinnedGroup },
      };

      beforeEach(() => {
        sharedFolders$.next([pinnedGroup, sharedNode("c1", orgA), sharedNode("c2", orgA)]);
      });

      it("shows the Pinned group expanded by default", () => {
        render({ type: "sharedFolders", organizationId: orgA });

        expect(row("pinned:c1")).toBeDefined();
      });

      it("navigates a pinned entry to the real folder and highlights only that entry", async () => {
        render({ type: "sharedFolders", organizationId: orgA });
        await click("pinned:c1");

        expect(router.url).toBe("/vault/org-a/shared-folders/c1");
        expect(isSelected("pinned:c1")).toBe(true);
        expect(isSelected("c1")).toBe(false);
      });

      it("highlights the tree entry when the folder is opened from the tree", async () => {
        render({ type: "sharedFolders", organizationId: orgA });
        await click("pinned:c1");
        await click("c1");

        expect(isSelected("c1")).toBe(true);
        expect(isSelected("pinned:c1")).toBe(false);
      });

      it("falls back to the tree entry once the pinned entry is gone", async () => {
        render({ type: "sharedFolders", organizationId: orgA });
        await click("pinned:c1");

        sharedFolders$.next([sharedNode("c1", orgA), sharedNode("c2", orgA)]);
        fixture.detectChanges();

        expect(isSelected("c1")).toBe(true);
      });

      it("keeps the Pinned group out of the stored expanded ids", async () => {
        expandedIds$.next(["c1"]);
        render({ type: "sharedFolders", organizationId: orgA });
        fixture.debugElement
          .query(By.directive(TreeViewComponent))
          .triggerEventHandler("expandedIdsChange", ["c1", "pinned", "pinned:c1"]);

        expect(treeService.setExpandedIds).toHaveBeenCalledWith(userId, ["c1"]);
      });
    });

    it("keeps the query params when the page is already in view", async () => {
      await navigateTo("/folders/b?type=login");
      render({ type: "folders" });
      await click("b");

      expect(router.url).toBe("/folders/b?type=login");
    });

    it("drops the query params when moving to another page", async () => {
      await navigateTo("/folders/b?type=login");
      render({ type: "folders" });
      await click("a");

      expect(router.url).toBe("/folders/a");
    });
  });

  describe("expansion", () => {
    it("passes the stored ids to the tree", () => {
      expandedIds$.next(["a"]);
      render({ type: "folders" });

      expect(row("a1")).toBeDefined();
    });

    it("stores the ids when a node is toggled", async () => {
      render({ type: "folders" });
      row("a").nativeElement.querySelector("[data-testid='tree-view-expander']").click();
      fixture.detectChanges();

      expect(treeService.setExpandedIds).toHaveBeenCalledWith(userId, ["a"]);
    });

    describe("with a state that writes asynchronously and then re-emits", () => {
      beforeEach(() => {
        treeService.setExpandedIds.mockImplementation(async (_userId, ids) => {
          await Promise.resolve();
          expandedIds$.next([...ids]);
        });
      });

      const expander = (id: string) =>
        row(id).nativeElement.querySelector("[data-testid='tree-view-expander']");
      const isExpanded = (id: string) => row(id).nativeElement.getAttribute("aria-expanded");
      const toggle = async (id: string) => {
        expander(id).click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
      };

      it("expands and collapses a node on every toggle", async () => {
        render({ type: "folders" });

        await toggle("a");
        expect(isExpanded("a")).toBe("true");
        expect(row("a1")).toBeDefined();

        await toggle("a");
        expect(isExpanded("a")).toBe("false");
        expect(row("a1")).toBeUndefined();

        await toggle("a");
        expect(isExpanded("a")).toBe("true");
      });

      it("collapses the parent of the selected node", async () => {
        expandedIds$.next(["a"]);
        await navigateTo("/folders/a1");
        render({ type: "folders" });
        expect(isExpanded("a")).toBe("true");

        await toggle("a");
        expect(isExpanded("a")).toBe("false");
        expect(row("a1")).toBeUndefined();

        await toggle("a");
        expect(isExpanded("a")).toBe("true");
        expect(row("a1")).toBeDefined();
      });

      it("expands and collapses with the arrow keys", async () => {
        render({ type: "folders" });
        const press = async (key: string) => {
          row("a").nativeElement.dispatchEvent(
            new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
          );
          fixture.detectChanges();
          await fixture.whenStable();
          fixture.detectChanges();
        };

        await press("ArrowRight");
        expect(isExpanded("a")).toBe("true");
        await press("ArrowLeft");
        expect(isExpanded("a")).toBe("false");
      });
    });

    it("keeps the stored ids of nodes it does not hold", async () => {
      expandedIds$.next(["other-tree-node"]);
      render({ type: "folders" });
      row("a").nativeElement.querySelector("[data-testid='tree-view-expander']").click();
      fixture.detectChanges();

      expect(treeService.setExpandedIds).toHaveBeenCalledWith(userId, ["other-tree-node", "a"]);
    });
  });

  describe("empty states", () => {
    it("explains an empty folder tree and offers to add a folder", () => {
      folders$.next([]);
      render({ type: "folders" });

      const empty = fixture.nativeElement.querySelector("[data-testid='tree-view-empty']");
      expect(empty.textContent).toContain("navTreeNoFolders");
      expect(empty.textContent).toContain("addFolder");
    });

    it("explains an empty shared folder tree without an add button", () => {
      sharedFolders$.next([]);
      render({ type: "sharedFolders", organizationId: orgA });

      const empty = fixture.nativeElement.querySelector("[data-testid='tree-view-empty']");
      expect(empty.textContent).toContain("navTreeNoSharedFolders");
      expect(empty.textContent).not.toContain("addFolder");
    });
  });

  describe("filter", () => {
    const manyFolders = (count: number) =>
      Array.from({ length: count }, (_, i) => folderNode(`f${i}`));

    it("is offered above 15 nodes", () => {
      folders$.next(manyFolders(16));
      render({ type: "folders" });

      expect(
        fixture.nativeElement.querySelector("[data-testid='tree-view-filter']"),
      ).not.toBeNull();
    });

    it("is not offered at 15 nodes", () => {
      folders$.next(manyFolders(15));
      render({ type: "folders" });

      expect(fixture.nativeElement.querySelector("[data-testid='tree-view-filter']")).toBeNull();
    });
  });
});
