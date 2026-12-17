import { inject } from "@angular/core";
import { ActivatedRouteSnapshot, CanActivateFn, Router } from "@angular/router";

/**
 * Redirects `/create-organization` to `settings/add-plan`, preserving all query params (and
 * fragment) so marketing deep links (e.g. `?plan=...&product=...&trialLength=...`) keep working.
 */
export const addPlanRedirectGuard: CanActivateFn = (route: ActivatedRouteSnapshot) =>
  inject(Router).createUrlTree(["/settings/add-plan"], {
    queryParams: route.queryParams,
    fragment: route.fragment ?? undefined,
  });
