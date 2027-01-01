import { EnvironmentSelectorComponentService } from "@bitwarden/angular/auth/environment-selector/environment-selector-component.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

/**
 * The web app switches environment by redirecting to the chosen cloud region's web URL, so:
 * - It can't switch to a self-hosted environment (`WebEnvironmentService.setEnvironment` throws for it).
 * - A self-hosted web app is tied to its own environment, so there is nothing to change.
 */
export class WebEnvironmentSelectorComponentService implements EnvironmentSelectorComponentService {
  showSelfHostedOption = false;
  canChangeEnvironment: boolean;

  constructor(platformUtilsService: PlatformUtilsService) {
    this.canChangeEnvironment = !platformUtilsService.isSelfHost();
  }
}
