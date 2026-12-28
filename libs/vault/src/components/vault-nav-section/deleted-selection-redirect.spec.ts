import { ChangeDetectionStrategy, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { OrganizationId, UserId } from "@bitwarden/common/types/guid";

import { VaultNavTreeNode, VaultNavTreeNodeKind } from "../../services/vault-nav-tree-nodes";
import { VaultNavTreeService } from "../../services/vault-nav-tree.service";

import { deletedSelectionRedirect$ } from "./deleted-selection-redirect";

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class DummyComponent {}

const userId = "user-id" as UserId;
const orgA = "org-a" as OrganizationId;

const folderNode = (id: string): VaultNavTreeNode => ({
  id,
  label: id,
  data: { kind: VaultNavTreeNodeKind.Folder, entityId: id },
});

const sharedNode = (id: string): VaultNavTreeNode => ({
  id,
  label: id,
  data: { kind: VaultNavTreeNodeKind.SharedFolder, entityId: id, organizationId: orgA },
});

describe("deletedSelectionRedirect$", () => {
  let router: Router;
  let redirects: string[][];

  const folders$ = new BehaviorSubject<VaultNavTreeNode[]>([]);
  const sharedFolders$ = new BehaviorSubject<VaultNavTreeNode[]>([]);
  const treeService = mock<VaultNavTreeService>();

  beforeEach(() => {
    folders$.next([folderNode("a"), folderNode("b")]);
    sharedFolders$.next([sharedNode("c1"), sharedNode("c2")]);
    treeService.folderTree$.mockReturnValue(folders$);
    treeService.sharedFolderTree$.mockReturnValue(sharedFolders$);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "folders/:folderId", component: DummyComponent },
          { path: "vault/:vaultId/shared-folders/:collectionId", component: DummyComponent },
        ]),
      ],
    });
    router = TestBed.inject(Router);
    redirects = [];
  });

  const watch = () =>
    deletedSelectionRedirect$(router, treeService, of(userId)).subscribe((c) => redirects.push(c));

  it("leaves for the folders list when the folder in view is deleted", async () => {
    await router.navigateByUrl("/folders/b");
    const sub = watch();

    folders$.next([folderNode("a")]);

    expect(redirects).toEqual([["/folders"]]);
    sub.unsubscribe();
  });

  it("leaves for the organization's list when the shared folder in view is deleted", async () => {
    await router.navigateByUrl("/vault/org-a/shared-folders/c1");
    const sub = watch();

    sharedFolders$.next([sharedNode("c2")]);

    expect(redirects).toEqual([["/vault", "org-a", "shared-folders"]]);
    sub.unsubscribe();
  });

  it("does not redirect to a stale link to a node held before the selection moved", async () => {
    await router.navigateByUrl("/folders/b");
    const sub = watch();
    await router.navigateByUrl("/folders/a");

    folders$.next([folderNode("a")]);
    await router.navigateByUrl("/folders/b");

    expect(redirects).toEqual([]);
    sub.unsubscribe();
  });

  it("does not redirect for a folder the tree never held", async () => {
    folders$.next([]);
    await router.navigateByUrl("/folders/b");
    const sub = watch();

    folders$.next([folderNode("a")]);

    expect(redirects).toEqual([]);
    sub.unsubscribe();
  });

  it("does not redirect from No folder when the last folder is deleted and its node drops out", async () => {
    folders$.next([folderNode("a"), folderNode("noFolder")]);
    await router.navigateByUrl("/folders/noFolder");
    const sub = watch();

    folders$.next([]);

    expect(redirects).toEqual([]);
    sub.unsubscribe();
  });
});
