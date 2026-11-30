import { InjectionToken } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

/**
 * The server restricts the whole `/two-factor` controller to the web client (`Policies.Web` requires
 * the `web` client id). Any other client gets a 403, and the shared ApiService answers every 403 on an
 * authenticated request by logging the user out. Desktop settings must therefore not call these
 * endpoints: the Two-step login and passkey cards link to the web vault, and the change email dialog
 * skips the two-step login email check.
 */
export const SETTINGS_WEB_CLIENT_ONLY_API = new InjectionToken<boolean>(
  "SETTINGS_WEB_CLIENT_ONLY_API",
  { providedIn: "root", factory: () => true },
);

/** Opens a web vault route (for example `settings/security/two-factor`) in the system browser. */
export async function launchWebVaultPath(
  environmentService: EnvironmentService,
  platformUtilsService: PlatformUtilsService,
  path: string,
): Promise<void> {
  const environment = await firstValueFrom(environmentService.environment$);
  platformUtilsService.launchUri(`${environment.getWebVaultUrl()}/#/${path}`);
}
