import { Routes } from "@angular/router";

import { AccessNameResolverService } from "../access-requests/access-name-resolver.service";

import { CoveragePageComponent } from "./coverage-page.component";
import { CoverageService } from "./coverage.service";

/**
 * The Coverage page ("Overview"), lazy-loaded with its services. They are provided on the route,
 * not the component, so stories and specs can stand in their own. The gaps come from
 * `GovernanceSdkService`, which `providePam()` binds app-wide.
 */
export const coverageRoutes: Routes = [
  {
    path: "",
    component: CoveragePageComponent,
    providers: [CoverageService, AccessNameResolverService],
  },
];
