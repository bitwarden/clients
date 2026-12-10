import { Router } from "@angular/router";

import { PasskeyReviewNavigationService } from "@bitwarden/angular/auth/passkey-review";
import { PasskeyReviewTarget } from "@bitwarden/common/auth/passkey-review";

import { AuthWebRoute } from "../../../constants/auth-web-route.constant";

const MANAGEMENT_ROUTES: Readonly<Record<PasskeyReviewTarget, string>> = Object.freeze({
  [PasskeyReviewTarget.Login]: AuthWebRoute.PasskeySettings,
  [PasskeyReviewTarget.TwoFactor]: AuthWebRoute.TwoFactorSettings,
});

/**
 * Web implementation of {@link PasskeyReviewNavigationService}. Opens the management page in the
 * current tab.
 */
export class WebPasskeyReviewNavigationService implements PasskeyReviewNavigationService {
  constructor(private router: Router) {}

  async openManagementPage(target: PasskeyReviewTarget): Promise<void> {
    await this.router.navigate(["/" + MANAGEMENT_ROUTES[target]]);
  }
}
