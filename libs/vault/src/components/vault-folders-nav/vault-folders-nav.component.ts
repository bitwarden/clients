import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { TreeNode } from "@bitwarden/common/vault/models/domain/tree-node";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { getNestedFolderTree } from "@bitwarden/common/vault/utils/folder-utils";
import { NavigationModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { EMPTY_NAME_PLACEHOLDER } from "../../models/folder-table-row";
import { folderCommands, foldersListCommands } from "../../models/vault-scope";

import { FolderNavNode, VaultFoldersNavNodeComponent } from "./vault-folders-nav-node.component";

/** The side nav's My folders group: every one of the user's folders, nested by path. */
@Component({
  selector: "vault-folders-nav",
  templateUrl: "./vault-folders-nav.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, NavigationModule, VaultFoldersNavNodeComponent],
})
export class VaultFoldersNavComponent {
  private readonly accountService = inject(AccountService);
  private readonly folderService = inject(FolderService);

  protected readonly foldersRoute = foldersListCommands();

  private readonly folders = toSignal(
    this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.folderService.folderViews$(userId)),
      // Drops the "No folder" entry, which has no id.
      map((folders) => folders.filter((folder) => !!folder.id)),
    ),
    { initialValue: [] as FolderView[] },
  );

  // An unnamed folder has no place in the path tree, so it trails flat, as on My folders.
  protected readonly nodes = computed<FolderNavNode[]>(() => {
    const folders = this.folders();
    return [
      ...getNestedFolderTree(folders.filter((folder) => !!folder.name)).map(toNavNode),
      ...folders
        .filter((folder) => !folder.name)
        .map((folder) => navNode(folder.id, EMPTY_NAME_PLACEHOLDER, [])),
    ];
  });
}

function toNavNode(node: TreeNode<FolderView>): FolderNavNode {
  return navNode(node.node.id, node.node.name, node.children.map(toNavNode));
}

// The route is built once here so `routerLink` gets a stable array.
function navNode(id: string, name: string, children: FolderNavNode[]): FolderNavNode {
  return { id, name, route: folderCommands(id), children };
}
