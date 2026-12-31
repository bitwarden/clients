import { NgModule } from "@angular/core";
import { RouterModule, Routes } from "@angular/router";

import { authGuard } from "@bitwarden/angular/auth/guards";
import { DESKTOP_PRODUCTS } from "@bitwarden/desktop/app/layout/product-switcher/desktop-product-switcher.component";
import { safeProvider } from "@bitwarden/ui-common";

import {
  firstOrganizationRedirectGuard,
  organizationGuard,
  productsFactory,
  ProjectsComponent,
  provideSecretsManager,
  SECRETS_MANAGER_ROUTE,
  SecretsComponent,
  secretsManagerGuard,
  SecretsManagerLayoutComponent,
} from "./secrets-manager";

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RouteDataProperties {}

// Mirrors the web vault's `/sm/:organizationId/secrets` and `/sm/:organizationId/projects`.
export const routes: Routes = [
  {
    path: SECRETS_MANAGER_ROUTE,
    canActivate: [authGuard, secretsManagerGuard],
    providers: provideSecretsManager(),
    children: [
      {
        path: "",
        pathMatch: "full",
        canActivate: [firstOrganizationRedirectGuard],
        children: [],
      },
      {
        path: ":organizationId",
        component: SecretsManagerLayoutComponent,
        canActivate: [organizationGuard],
        children: [
          { path: "", pathMatch: "full", redirectTo: "secrets" },
          { path: "secrets", component: SecretsComponent },
          { path: "projects", component: ProjectsComponent },
          { path: "projects/:projectId", component: SecretsComponent },
        ],
      },
    ],
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  providers: [safeProvider({ provide: DESKTOP_PRODUCTS, useFactory: productsFactory, deps: [] })],
  exports: [RouterModule],
})
export class AppRoutingModule {}
