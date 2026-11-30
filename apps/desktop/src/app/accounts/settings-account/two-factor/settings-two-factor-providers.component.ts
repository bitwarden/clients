import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ButtonModule, SegmentedCardComponent, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { launchWebVaultPath } from "../web-client-only-api";

/**
 * "Two-step login" card on the account Security settings page. The server only accepts two-step
 * login requests from the web client (a 403 would sign the user out), so the card makes no request
 * and links to the web vault instead.
 */
@Component({
  selector: "app-settings-two-factor-providers",
  templateUrl: "settings-two-factor-providers.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, I18nPipe, SegmentedCardComponent, TypographyModule],
})
export class SettingsTwoFactorProvidersComponent {
  private readonly environmentService = inject(EnvironmentService);
  private readonly platformUtilsService = inject(PlatformUtilsService);

  protected async openWebVault(): Promise<void> {
    await launchWebVaultPath(
      this.environmentService,
      this.platformUtilsService,
      "settings/security/two-factor",
    );
  }
}
