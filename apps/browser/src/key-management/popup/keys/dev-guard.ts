import { inject } from "@angular/core";
import { CanActivateFn, Router } from "@angular/router";

import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

/**
 * Allows the route only in development builds. Redirects to the vault otherwise.
 */
export const devGuard: CanActivateFn = () => {
  if (inject(PlatformUtilsService).isDev()) {
    return true;
  }

  return inject(Router).createUrlTree(["/tabs/vault"]);
};
