import { EnvironmentInjector, inject, runInInjectionContext } from "@angular/core";
import { CanActivateFn } from "@angular/router";
import { firstValueFrom, isObservable } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { organizationRedirectGuard } from "@bitwarden/web-vault/app/admin-console/organizations/guards/org-redirect.guard";

import { pamLandingRoute } from "./pam-landing-route";

/**
 * Sends a member from `/pam`, which is not a page, to the first PAM section they can open.
 *
 * Reads the Coverage flag first because `pamLandingRoute` is synchronous and cannot, then runs the
 * shared redirect guard inside the injection context it needs, which an `await` would otherwise
 * have left. Remove with the `PamGovernanceCoverage` flag, back to `organizationRedirectGuard`.
 */
export const pamLandingGuard: CanActivateFn = async (route, state) => {
  const injector = inject(EnvironmentInjector);
  const coverageEnabled = await inject(ConfigService).getFeatureFlag(
    FeatureFlag.PamGovernanceCoverage,
  );

  const redirectGuard = organizationRedirectGuard((organization) =>
    pamLandingRoute(organization, coverageEnabled),
  );
  const result = runInInjectionContext(injector, () => redirectGuard(route, state));
  return isObservable(result) ? firstValueFrom(result) : result;
};
