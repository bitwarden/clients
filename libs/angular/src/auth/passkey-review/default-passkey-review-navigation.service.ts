import { firstValueFrom } from "rxjs";

import { PasskeyReviewTarget } from "@bitwarden/common/auth/passkey-review";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { PasskeyReviewNavigationService } from "./passkey-review-navigation.service";
import { PasskeyReviewWebRoute } from "./passkey-review-web-route";

/**
 * Opens the passkey management pages in the web vault, for clients that cannot manage passkeys.
 */
export class DefaultPasskeyReviewNavigationService implements PasskeyReviewNavigationService {
  constructor(
    private environmentService: EnvironmentService,
    private platformUtilsService: PlatformUtilsService,
  ) {}

  async openManagementPage(target: PasskeyReviewTarget): Promise<void> {
    const env = await firstValueFrom(this.environmentService.environment$);
    this.platformUtilsService.launchUri(
      `${env.getWebVaultUrl()}/#/${PasskeyReviewWebRoute[target]}`,
    );
  }
}
