import { NgModule } from "@angular/core";
import { RouterModule, Routes } from "@angular/router";

import {
  MY_ITEMS_ROUTE,
  MY_ITEMS_ROUTE_DATA,
  organizationVaultGuard,
  SHARED_FOLDERS_ROUTE,
  vaultFilterLegacyRedirectGuard,
  vaultFilterRestoreGuard,
  vaultScopeGuard,
  type VaultScopeRouteData,
} from "@bitwarden/vault";

import { RouteDataProperties } from "../../core";

import { SharedFoldersComponent } from "./shared-folders/shared-folders.component";
import { VaultNextComponent } from "./vault-next.component";

const routes: Routes = [
  {
    path: "",
    component: VaultNextComponent,
    data: { titleId: "vaults", vaultFilterScope: true } satisfies RouteDataProperties &
      VaultScopeRouteData,
    // Order matters: the legacy rewrite runs first, so a pre-namespace URL's own filters win
    // over the remembered ones.
    canActivate: [vaultFilterLegacyRedirectGuard, vaultFilterRestoreGuard],
  },
  {
    path: ":vaultId",
    component: VaultNextComponent,
    canActivate: [vaultScopeGuard, vaultFilterRestoreGuard],
    data: { titleId: "vaults", vaultFilterScope: true } satisfies RouteDataProperties &
      VaultScopeRouteData,
  },
  // An organization's "My items" collection. A page of the vault rather than one of its shared
  // folders, so it sits alongside the list rather than under it — see `MY_ITEMS_ROUTE`.
  {
    path: `:vaultId/${MY_ITEMS_ROUTE}`,
    component: VaultNextComponent,
    canActivate: [vaultScopeGuard, vaultFilterRestoreGuard],
    data: {
      ...MY_ITEMS_ROUTE_DATA,
      titleId: "vaults",
      vaultFilterScope: true,
    } satisfies RouteDataProperties & VaultScopeRouteData,
  },
  // An organization vault's shared folders.
  {
    path: `:vaultId/${SHARED_FOLDERS_ROUTE}`,
    component: SharedFoldersComponent,
    canActivate: [organizationVaultGuard, vaultScopeGuard],
    data: { titleId: "sharedFolders" },
  },
  // The shared folder a vault has been drilled into. Drilling deeper replaces the `:collectionId`
  // segment rather than adding to it — see `vaultScopeCommands`.
  {
    path: `:vaultId/${SHARED_FOLDERS_ROUTE}/:collectionId`,
    component: VaultNextComponent,
    canActivate: [vaultScopeGuard, vaultFilterRestoreGuard],
    data: { titleId: "vaults", vaultFilterScope: true } satisfies RouteDataProperties &
      VaultScopeRouteData,
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class VaultRoutingModule {}
