import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { isActive, NavigationEnd, Router } from "@angular/router";
import { filter, map, startWith, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CollectionId, OrganizationId } from "@bitwarden/common/types/guid";
import {
  DialogService,
  LinkModule,
  SideNavService,
  TreeViewComponent,
  TreeViewNode,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { folderCommands, vaultScopeCommands, VaultScopeType } from "../../models/vault-scope";
import { EXACT_PATH } from "../../routing/exact-path";
import {
  collectIds,
  isPinnedNodeId,
  PINNED_GROUP_ID,
  VaultNavTreeNode,
  VaultNavTreeNodeKind,
} from "../../services/vault-nav-tree-nodes";
import { VaultNavTreeService } from "../../services/vault-nav-tree.service";
import { AddEditFolderDialogComponent } from "../add-edit-folder-dialog/add-edit-folder-dialog.component";

import { highlightedNodeId, parseNavTreeSelection } from "./nav-tree-selection";

/** Which tree to render: the user's folders, or one organization's shared folders. */
export type VaultNavTreeSource =
  | { type: "folders" }
  | {
      type: "sharedFolders";
      organizationId: OrganizationId;
      /** Names the organization in the tree's accessible name, since each organization has a tree. */
      organizationName?: string;
    };

/** Above this many nodes in total the tree offers a filter box. */
const FILTER_THRESHOLD = 15;

const countNodes = (nodes: readonly TreeViewNode[]): number =>
  nodes.reduce((total, node) => total + 1 + countNodes(node.children ?? []), 0);

/**
 * A persistent tree of the user's folders or of one organization's shared folders, for the side
 * nav. The page in view selects its node, and activating a node navigates to that node's page.
 */
@Component({
  selector: "vault-nav-tree",
  templateUrl: "./vault-nav-tree.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TreeViewComponent, LinkModule, I18nPipe],
})
export class VaultNavTreeComponent {
  readonly source = input.required<VaultNavTreeSource>();

  private readonly accountService = inject(AccountService);
  private readonly dialogService = inject(DialogService);
  private readonly i18nService = inject(I18nService);
  private readonly router = inject(Router);
  private readonly sideNavService = inject(SideNavService);
  private readonly treeService = inject(VaultNavTreeService);

  private readonly userId$ = this.accountService.activeAccount$.pipe(getUserId);
  private readonly userId = toSignal(this.userId$);
  // Created here, in the injection context, rather than inside the user switchMap below.
  private readonly source$ = toObservable(this.source);

  /** Whether the side nav is open. Collapsed, the tree is a rail of top-level folder icons. */
  protected readonly sideNavOpen = this.sideNavService.open;

  protected readonly ariaLabel = computed(() => {
    const source = this.source();
    if (source.type === "folders") {
      return this.i18nService.t("folders");
    }
    return source.organizationName == null
      ? this.i18nService.t("sharedFolders")
      : this.i18nService.t("sharedFoldersInParent", source.organizationName);
  });

  /** `undefined` until the folders or collections have decrypted. */
  protected readonly nodes = toSignal(
    this.userId$.pipe(
      switchMap((userId) =>
        this.source$.pipe(
          switchMap((source) =>
            source.type === "folders"
              ? this.treeService.folderTree$(userId)
              : this.treeService.sharedFolderTree$(userId, source.organizationId),
          ),
        ),
      ),
    ),
  );

  /**
   * What the tree renders. The rail shows only top-level folders, so it leaves out the Pinned
   * group: a header that cannot be activated, whose entries are copies of folders listed anyway.
   */
  protected readonly visibleNodes = computed(() => {
    const nodes = this.nodes();
    return this.sideNavOpen()
      ? nodes
      : nodes?.filter(
          (node) => (node as VaultNavTreeNode).data?.kind !== VaultNavTreeNodeKind.PinnedGroup,
        );
  });

  private readonly storedExpandedIds = toSignal(
    this.userId$.pipe(switchMap((userId) => this.treeService.expandedIds$(userId))),
    { initialValue: [] },
  );

  /**
   * The expanded nodes inside the Pinned group, the group itself included. Held for the session
   * rather than stored, so the group starts open and the stored ids only ever name real folders.
   */
  private readonly pinnedExpandedIds = signal<readonly string[]>([PINNED_GROUP_ID]);

  protected readonly expandedIds = computed(() => [
    ...this.storedExpandedIds(),
    ...this.pinnedExpandedIds(),
  ]);

  /** The pinned entry the user last activated, if the page in view came from it. */
  private readonly activatedPinnedId = signal<string | null>(null);

  private readonly selection = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      startWith(undefined),
      map(() => parseNavTreeSelection(this.router.parseUrl(this.router.url))),
    ),
    { initialValue: parseNavTreeSelection(this.router.parseUrl(this.router.url)) },
  );

  /** The real folder id the page in view names, if it belongs to this tree. */
  private readonly viewedId = computed(() => {
    const selection = this.selection();
    const source = this.source();
    if (source.type === "folders") {
      return selection?.kind === "folder" ? selection.folderId : null;
    }
    return selection?.kind === "sharedFolder" && selection.organizationId === source.organizationId
      ? selection.collectionId
      : null;
  });

  /**
   * The row to highlight: the pinned entry the page was opened from, else the folder's place in
   * the tree. Only one of the two is highlighted.
   */
  protected readonly selectedId = computed(() => {
    // The rail has no pinned entries, so the folder's own place in the tree is what it highlights.
    const pinnedId = this.sideNavOpen() ? this.activatedPinnedId() : null;
    return highlightedNodeId(
      this.viewedId(),
      pinnedId != null && this.nodeIds().has(pinnedId) ? pinnedId : null,
    );
  });

  private readonly nodeIds = computed(() => collectIds(this.nodes() ?? []));

  protected readonly filterable = computed(() => countNodes(this.nodes() ?? []) > FILTER_THRESHOLD);

  protected setExpandedIds(ids: readonly string[]): void {
    const userId = this.userId();
    if (userId == null) {
      return;
    }
    // The Pinned group and its entries are not stored; they are expanded again each session.
    const isPinned = (id: string) => id === PINNED_GROUP_ID || isPinnedNodeId(id);
    this.pinnedExpandedIds.set(ids.filter(isPinned));

    // Both trees share one stored set, so the ids of nodes this tree does not hold are kept.
    const own = this.nodeIds();
    const kept = this.storedExpandedIds().filter((id) => !own.has(id));
    void this.treeService.setExpandedIds(userId, [
      ...kept,
      ...ids.filter((id) => !isPinned(id) && own.has(id)),
    ]);
  }

  protected activate(node: TreeViewNode): void {
    this.activatedPinnedId.set(isPinnedNodeId(node.id) ? node.id : null);
    const commands = this.commandsFor(node as VaultNavTreeNode);
    if (commands == null) {
      return;
    }
    // A click on the page in view keeps its filters; any other click starts the page afresh.
    const onCurrentPage = isActive(this.router.createUrlTree(commands), this.router, EXACT_PATH)();
    void this.router.navigate(commands, {
      queryParamsHandling: onCurrentPage ? "preserve" : undefined,
    });
  }

  private commandsFor(node: VaultNavTreeNode): string[] | undefined {
    const data = node.data;
    switch (data?.kind) {
      case VaultNavTreeNodeKind.Folder:
      case VaultNavTreeNodeKind.NoFolder:
        return folderCommands(node.id);
      // Pinned entries are shared folders, so they route by their real `entityId`, not their id.
      case VaultNavTreeNodeKind.SharedFolder:
        return data.organizationId == null
          ? undefined
          : vaultScopeCommands({
              type: VaultScopeType.Organization,
              organizationId: data.organizationId,
              collectionId: data.entityId as CollectionId,
            });
      default:
        return undefined;
    }
  }

  protected addFolder(): void {
    AddEditFolderDialogComponent.open(this.dialogService);
  }
}
