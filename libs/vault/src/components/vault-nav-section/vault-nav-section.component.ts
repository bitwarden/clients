import { NgComponentOutlet, NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, signal, Type } from "@angular/core";
import { takeUntilDestroyed, toObservable, toSignal } from "@angular/core/rxjs-interop";
import { isActive, IsActiveMatchOptions, QueryParamsHandling, Router } from "@angular/router";
import { EMPTY, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import {
  A11yTitleDirective,
  HoverRevealContainerDirective,
  HoverRevealDirective,
  IconModule,
  IconTileComponent,
  IconTileOptions,
  NavigationModule,
  PopoverModule,
  SideNavService,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { ALL_ITEMS_ICON_TILE, navIconTile } from "../../models/vault-icon-tile";
import { VaultNavItemType, VaultNavItemViewModel } from "../../models/vault-nav-view-model";
import {
  ALL_ITEMS_SCOPE,
  isPersonalOnly,
  foldersListCommands,
  MY_ITEMS_ROUTE,
  sharedFoldersCommands,
  showsVaultsSection,
  vaultScopeCommands,
  VaultScopeType,
} from "../../models/vault-scope";
import { EXACT_PATH } from "../../routing/exact-path";
import { VaultNavTreeService } from "../../services/vault-nav-tree.service";
import { VaultNavService } from "../../services/vault-nav.service";
import {
  VAULT_NAV_ORGANIZATION_OPTIONS,
  VaultNavOrganizationOptions,
} from "../../tokens/vault-nav-organization-options.token";
import { CoachmarkStep } from "../coachmark/coachmark-step";
import { CoachmarkComponent } from "../coachmark/coachmark.component";
import { CoachmarkService } from "../coachmark/coachmark.service";
import {
  VaultNavTreeComponent,
  VaultNavTreeSource,
} from "../vault-nav-tree/vault-nav-tree.component";
import { VaultPinnedNavComponent } from "../vault-pinned-nav/vault-pinned-nav.component";

import { deletedSelectionRedirect$ } from "./deleted-selection-redirect";

/**
 * Renders the Password Manager side-nav Vaults section from the shared {@link VaultNavService}
 * view-model, linking each entry to the vault route that scopes the page to it.
 */
@Component({
  selector: "vault-nav-section",
  templateUrl: "./vault-nav-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    NgComponentOutlet,
    HoverRevealContainerDirective,
    HoverRevealDirective,
    I18nPipe,
    NavigationModule,
    IconTileComponent,
    IconModule,
    A11yTitleDirective,
    PopoverModule,
    VaultPinnedNavComponent,
    VaultNavTreeComponent,
    CoachmarkComponent,
  ],
})
export class VaultNavSectionComponent {
  protected readonly VaultNavItemType = VaultNavItemType;

  private readonly vaultNavService = inject(VaultNavService);
  private readonly accountService = inject(AccountService);
  private readonly router = inject(Router);
  private readonly vaultNavTreeService = inject(VaultNavTreeService);
  protected readonly coachmark = inject(CoachmarkService);
  protected readonly sideNavOpen = inject(SideNavService).open;

  protected readonly organizationOptions = inject<Type<VaultNavOrganizationOptions>>(
    VAULT_NAV_ORGANIZATION_OPTIONS,
    { optional: true },
  );

  protected readonly vaultNav = toSignal(
    this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.vaultNavService.viewModel$(userId)),
    ),
  );

  protected readonly treeEnabled = this.vaultNavTreeService.enabled;

  constructor() {
    toObservable(this.treeEnabled)
      .pipe(
        switchMap((enabled) =>
          enabled
            ? deletedSelectionRedirect$(
                this.router,
                this.vaultNavTreeService,
                this.accountService.activeAccount$.pipe(getUserId),
              )
            : EMPTY,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((commands) => void this.router.navigate(commands, { replaceUrl: true }));
  }

  /** Held as a field so the tree's input stays the same object across change detection passes. */
  protected readonly foldersSource: VaultNavTreeSource = { type: "folders" };

  /** Where the Folders group reads the page in view from, to open itself on a folder page. */
  protected readonly foldersRoute = foldersListCommands();

  /**
   * Clicking the Folders group row opens the My folders page, on top of the group expanding or
   * collapsing itself. Already on that page, navigating again would drop its filters and sort.
   */
  protected async openFolders() {
    const foldersUrl = this.router.createUrlTree(this.foldersRoute);
    if (!this.router.isActive(foldersUrl, EXACT_PATH)) {
      await this.router.navigateByUrl(foldersUrl);
    }
  }

  private readonly sharedFolderSources = computed(
    () =>
      new Map<string, VaultNavTreeSource>(
        this.vaultNav()
          ?.vaults.filter((vault) => vault.type !== VaultNavItemType.Personal)
          .map((vault) => [
            vault.id,
            {
              type: "sharedFolders",
              organizationId: vault.id as OrganizationId,
              organizationName: vault.label,
            },
          ]) ?? [],
      ),
  );

  protected sharedFolderSource(vault: VaultNavItemViewModel): VaultNavTreeSource | undefined {
    return this.sharedFolderSources().get(vault.id);
  }

  protected readonly allItemsRoute = vaultScopeCommands(ALL_ITEMS_SCOPE);

  protected readonly allItemsTile = ALL_ITEMS_ICON_TILE;

  /**
   * The match for the two entries naming a whole vault — All items and an organization's All vault
   * items. Every deeper destination nests under the route each links to, so `routerLinkActive`'s
   * default subset match would leave them lit alongside the page the user actually picked.
   *
   * Shared folders and My items stay on that default: the first stands in for its drill-ins, and
   * nothing nests under the second.
   */
  protected readonly exactRouteOptions: IsActiveMatchOptions = EXACT_PATH;

  /** `bit-nav-item`'s own default, for the Shared folders entry while the tree is off. */
  protected readonly defaultRouteOptions: IsActiveMatchOptions = {
    paths: "subset",
    queryParams: "ignored",
    fragment: "ignored",
    matrixParams: "ignored",
  };

  /**
   * Each vault's route commands, by vault id. Precomputed rather than built per call so the
   * template hands `routerLink` a stable array — a new one on every change detection pass would
   * have it recompute each link's href continuously.
   */
  private readonly vaultRoutes = computed(
    () =>
      new Map(
        this.vaultNav()?.vaults.map((vault) => [
          vault.id,
          vaultScopeCommands(
            vault.type === VaultNavItemType.Personal
              ? { type: VaultScopeType.MyVault }
              : { type: VaultScopeType.Organization, organizationId: vault.id as OrganizationId },
          ),
        ]) ?? [],
      ),
  );

  /**
   * Each organization vault's shared folders route, by vault id. Precomputed for the same reason
   * {@link vaultRoutes} is. Personal vaults have no shared folders, so they get no entry.
   */
  private readonly sharedFolderRoutes = computed(
    () =>
      new Map(
        this.vaultNav()
          ?.vaults.filter((vault) => vault.type !== VaultNavItemType.Personal)
          .map((vault) => [vault.id, sharedFoldersCommands(vault.id as OrganizationId)]) ?? [],
      ),
  );

  /** "My items" route commands for each organization holding one, by vault id. */
  private readonly myItemsRoutes = computed(
    () =>
      new Map(
        this.vaultNav()
          ?.vaults.filter((vault) => vault.defaultUserCollectionId != null)
          .map((vault) => [
            vault.id,
            vaultScopeCommands({
              type: VaultScopeType.Organization,
              organizationId: vault.id as OrganizationId,
              collectionId: MY_ITEMS_ROUTE,
            }),
          ]) ?? [],
      ),
  );

  /**
   * Whether each entry's route names the page in view, paired with the route. Matched on the exact
   * path, so a Shared folders drill-in is not that entry's own page — see
   * {@link exactRouteOptions}. Rebuilt only when the vault list changes; each `isActive` signal
   * tracks the router from then on.
   */
  private readonly entryActive = computed(() => {
    const routes = [
      this.allItemsRoute,
      ...this.vaultRoutes().values(),
      ...this.sharedFolderRoutes().values(),
      ...this.myItemsRoutes().values(),
    ];
    return routes.map(
      (route) =>
        [route, isActive(this.router.createUrlTree(route), this.router, EXACT_PATH)] as const,
    );
  });

  /**
   * Compared by reference against the arrays the template binds, which {@link vaultRoutes},
   * {@link sharedFolderRoutes} and {@link myItemsRoutes} keep stable.
   */
  private readonly currentPageRoute = computed(
    () => this.entryActive().find(([, active]) => active())?.[0],
  );

  /**
   * `"preserve"` for the entry naming the page in view, which makes its click a no-op; unset for
   * every other entry, so moving between scopes resets the filters rather than carrying one
   * scope's into another.
   */
  protected queryParamsHandling(route: string[] | undefined): QueryParamsHandling | undefined {
    return route != null && route === this.currentPageRoute() ? "preserve" : undefined;
  }

  /** The ids of the organizations whose Pinned section holds the folder in view. */
  private readonly pinnedFolderInViewIds = signal<ReadonlySet<string>>(new Set());

  protected setPinnedFolderInView(vault: VaultNavItemViewModel, inView: boolean): void {
    this.pinnedFolderInViewIds.update((ids) => {
      const next = new Set(ids);
      if (inView) {
        next.add(vault.id);
      } else {
        next.delete(vault.id);
      }
      return next;
    });
  }

  /**
   * Whether a folder in this vault's Pinned section is in view. Shared folders then stays unlit, so
   * the folder is the only entry highlighted rather than one of two.
   */
  protected pinnedFolderInView(vault: VaultNavItemViewModel): boolean {
    return this.pinnedFolderInViewIds().has(vault.id);
  }

  /** Whether to render one unscoped entry rather than All items and a list. */
  protected readonly personalOnly = computed(() => {
    const nav = this.vaultNav();
    return nav != null && isPersonalOnly(nav);
  });

  protected organizationId(vault: VaultNavItemViewModel): OrganizationId {
    return vault.id as OrganizationId;
  }

  /** Whether to render the Vaults header over the list of vaults. */
  protected readonly showsVaultsSection = computed(() => {
    const nav = this.vaultNav();
    return nav != null && showsVaultsSection(nav);
  });

  protected vaultRoute(vault: VaultNavItemViewModel): string[] | undefined {
    return this.vaultRoutes().get(vault.id);
  }

  protected sharedFoldersRoute(vault: VaultNavItemViewModel): string[] | undefined {
    return this.sharedFolderRoutes().get(vault.id);
  }

  /** The one Shared folders entry the coachmark anchors, of the one each organization renders. */
  private readonly coachmarkVaultId = computed(
    () => this.vaultNav()?.vaults.find((vault) => vault.type !== VaultNavItemType.Personal)?.id,
  );

  /** Whether the tour's popover anchors to this vault's Shared folders entry. */
  protected coachmarkTargets(vault: VaultNavItemViewModel): boolean {
    return (
      (this.coachmark.isStepActive("shareWithCollections") ||
        this.coachmark.isStepActive("sharedFolders")) &&
      vault.id === this.coachmarkVaultId()
    );
  }

  /** Where the popover sits, which depends on which tour's Shared folders step is active. */
  protected coachmarkPosition(): CoachmarkStep["position"] | undefined {
    return this.coachmark.getStepPosition(
      this.coachmark.isStepActive("sharedFolders") ? "sharedFolders" : "shareWithCollections",
    );
  }

  /**
   * Whether this vault's group has to stay open for the tour to reach its Shared folders entry.
   * Held for the whole tour rather than only for its own step: a collapsed group has no entry to
   * anchor, and one that mounts in the same change detection cycle the popover opens in leaves
   * `TemplatePortal` with no root nodes to move, so the popover renders inline in the nav instead
   * of in its overlay.
   */
  protected coachmarkExpands(vault: VaultNavItemViewModel): boolean {
    return this.coachmark.isRunning() && vault.id === this.coachmarkVaultId();
  }

  protected myItemsRoute(vault: VaultNavItemViewModel): string[] | undefined {
    return this.myItemsRoutes().get(vault.id);
  }

  /**
   * The nav entry's icon tile. Organization entries resolve through the themed decorative variants;
   * the personal entry keeps its avatar-matched hex. See `vault-icon-tile.ts` for why they differ.
   */
  protected tile(vault: VaultNavItemViewModel): IconTileOptions {
    return navIconTile(vault);
  }
}
