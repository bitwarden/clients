import { Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";

import { PasskeyReviewWebRoute } from "@bitwarden/angular/auth/passkey-review";
import { PasskeyReviewTarget } from "@bitwarden/common/auth/passkey-review";

import { WebPasskeyReviewNavigationService } from "./web-passkey-review-navigation.service";

describe("WebPasskeyReviewNavigationService", () => {
  let router: MockProxy<Router>;
  let service: WebPasskeyReviewNavigationService;

  beforeEach(() => {
    router = mock<Router>();
    service = new WebPasskeyReviewNavigationService(router);
  });

  it.each([PasskeyReviewTarget.Login, PasskeyReviewTarget.TwoFactor])(
    "navigates to the %s management page",
    async (target) => {
      await service.openManagementPage(target);

      expect(router.navigate).toHaveBeenCalledWith(["/" + PasskeyReviewWebRoute[target]]);
    },
  );
});
