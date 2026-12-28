import { NavigationEnd, Router } from "@angular/router";
import {
  combineLatest,
  distinctUntilChanged,
  EMPTY,
  filter,
  map,
  Observable,
  pairwise,
  startWith,
  switchMap,
} from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";

import { foldersListCommands, sharedFoldersCommands } from "../../models/vault-scope";
import { collectIds } from "../../services/vault-nav-tree-nodes";
import { VaultNavTreeService } from "../../services/vault-nav-tree.service";
import { NO_FOLDER } from "../../utils/vault-filter-predicates";
import { parseNavTreeSelection } from "../vault-nav-tree/nav-tree-selection";

/**
 * Emits the commands of the list page to leave for when the folder in view is deleted. Only a node
 * the tree has held is treated as deleted, so a link to a folder that never existed stays put. It
 * watches the service rather than a mounted tree, since a collapsed group mounts no tree.
 */
export function deletedSelectionRedirect$(
  router: Router,
  treeService: VaultNavTreeService,
  userId$: Observable<UserId>,
): Observable<string[]> {
  const selection$ = router.events.pipe(
    filter((event) => event instanceof NavigationEnd),
    startWith(undefined),
    map(() => parseNavTreeSelection(router.parseUrl(router.url))),
    distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
  );

  return combineLatest([userId$, selection$]).pipe(
    switchMap(([userId, selection]) => {
      if (selection == null) {
        return EMPTY;
      }
      const isFolder = selection.kind === "folder";
      const id = isFolder ? selection.folderId : selection.collectionId;
      // "No folder" is not a folder that can be deleted; it only drops out when the last folder does.
      if (isFolder && id === NO_FOLDER) {
        return EMPTY;
      }
      const nodes$ = isFolder
        ? treeService.folderTree$(userId)
        : treeService.sharedFolderTree$(userId, selection.organizationId);
      return nodes$.pipe(
        map((nodes) => collectIds(nodes).has(id)),
        pairwise(),
        filter(([held, present]) => held && !present),
        map(() =>
          isFolder ? foldersListCommands() : sharedFoldersCommands(selection.organizationId),
        ),
      );
    }),
  );
}
