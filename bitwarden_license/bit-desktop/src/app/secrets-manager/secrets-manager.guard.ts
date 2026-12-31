import { inject } from "@angular/core";
import { CanActivateFn, Router } from "@angular/router";
import { filter, map, take } from "rxjs";

import { SecretsManagerAccessService } from "./secrets-manager-access.service";
import { secretsManagerProduct } from "./secrets-manager.product";

/** Admits the active account only if it may use Secrets Manager; otherwise returns to the vault. */
export const secretsManagerGuard: CanActivateFn = () => {
  const router = inject(Router);
  return inject(SecretsManagerAccessService).allowed$.pipe(
    filter((allowed) => allowed !== null),
    map((allowed) => allowed || router.parseUrl("/")),
  );
};

/** Sends `/secrets-manager` to the first eligible organization's secrets, as the web vault does. */
export const firstOrganizationRedirectGuard: CanActivateFn = () => {
  const router = inject(Router);
  return inject(SecretsManagerAccessService).organizations$.pipe(
    filter((orgs) => orgs !== null),
    take(1),
    map((orgs) =>
      orgs.length > 0
        ? router.createUrlTree([secretsManagerProduct.route, orgs[0].id, "secrets"])
        : router.parseUrl("/"),
    ),
  );
};

/** Admits `:organizationId` only for an eligible organization; otherwise picks the first one. */
export const organizationGuard: CanActivateFn = (route) => {
  const router = inject(Router);
  const organizationId = route.paramMap.get("organizationId");
  return inject(SecretsManagerAccessService).organizations$.pipe(
    filter((orgs) => orgs !== null),
    take(1),
    map(
      (orgs) =>
        orgs.some((org) => org.id === organizationId) ||
        router.parseUrl(secretsManagerProduct.route),
    ),
  );
};
