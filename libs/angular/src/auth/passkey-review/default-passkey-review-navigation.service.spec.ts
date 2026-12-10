import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { PasskeyReviewTarget } from "@bitwarden/common/auth/passkey-review";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DefaultPasskeyReviewNavigationService } from "./default-passkey-review-navigation.service";

describe("DefaultPasskeyReviewNavigationService", () => {
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let service: DefaultPasskeyReviewNavigationService;

  beforeEach(() => {
    // A plain object: a mock proxy has a `then` member, so awaiting it would never settle.
    const environment = {
      getWebVaultUrl: () => "https://vault.example.com",
    } as Partial<Environment> as Environment;
    const environmentService = mock<EnvironmentService>();
    Object.defineProperty(environmentService, "environment$", { value: of(environment) });
    platformUtilsService = mock<PlatformUtilsService>();

    service = new DefaultPasskeyReviewNavigationService(environmentService, platformUtilsService);
  });

  it.each([
    [PasskeyReviewTarget.Login, "https://vault.example.com/#/settings/security/passkeys"],
    [PasskeyReviewTarget.TwoFactor, "https://vault.example.com/#/settings/security/two-factor"],
  ])("opens the %s management page in the web vault", async (target, expectedUrl) => {
    await service.openManagementPage(target);

    expect(platformUtilsService.launchUri).toHaveBeenCalledWith(expectedUrl);
  });
});
