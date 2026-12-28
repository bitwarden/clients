import { Routes } from "@angular/router";

import { safeProvider } from "@bitwarden/ui-common";

import { AccessNameResolverService } from "../access-requests/access-name-resolver.service";

import { CoverageDataService } from "./coverage-data.service";
import { CoveragePageComponent } from "./coverage-page.component";
import { CoverageService } from "./coverage.service";
import { MockCoverageDataService } from "./mock-coverage-data.service";

/**
 * The Coverage insights page, lazy-loaded with its services. They are provided on the route, not
 * the component, so stories and specs can stand in their own.
 */
export const coverageRoutes: Routes = [
  {
    path: "",
    component: CoveragePageComponent,
    providers: [
      CoverageService,
      AccessNameResolverService,
      // TEMPORARY: mock gaps until the server endpoint is deployed. Swap for the SDK-backed service.
      safeProvider({ provide: CoverageDataService, useClass: MockCoverageDataService, deps: [] }),
    ],
  },
];
