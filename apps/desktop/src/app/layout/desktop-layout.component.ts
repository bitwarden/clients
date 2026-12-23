import { Component, inject } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { RouterModule } from "@angular/router";
import { map } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { PasswordManagerLogo } from "@bitwarden/assets/svg";
import { DeviceType } from "@bitwarden/common/enums";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogService, LayoutComponent, NavigationModule } from "@bitwarden/components";
import { SendPolicyService } from "@bitwarden/send-ui";
import { I18nPipe } from "@bitwarden/ui-common";
import { VaultManageNavComponent, VaultNavSectionComponent } from "@bitwarden/vault";

import { SettingsNavComponent } from "../accounts/settings/settings-nav.component";
import { ExportDesktopComponent } from "../tools/export/export-desktop.component";
import { CredentialGeneratorComponent } from "../tools/generator/credential-generator.component";
import { SendFiltersNavComponent } from "../tools/send/send-filters-nav.component";

import { DesktopSideNavComponent } from "./desktop-side-nav.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-layout",
  imports: [
    RouterModule,
    I18nPipe,
    LayoutComponent,
    NavigationModule,
    DesktopSideNavComponent,
    SendFiltersNavComponent,
    VaultNavSectionComponent,
    VaultManageNavComponent,
    SettingsNavComponent,
  ],
  templateUrl: "./desktop-layout.component.html",
})
export class DesktopLayoutComponent {
  private dialogService = inject(DialogService);
  private sendPolicyService = inject(SendPolicyService);
  private platformUtilsService = inject(PlatformUtilsService);

  protected readonly logo = PasswordManagerLogo;

  /**
   * Shows the reverse Premium trial's reminder and trial-ended prompts. Subscribed here because
   * this screen is only shown to a signed-in user with an unlocked vault.
   */
  private readonly premiumTrialEndPrompt = inject(PremiumTrialEndPromptService)
    .promptWhenTrialEnds$.pipe(takeUntilDestroyed())
    .subscribe();

  protected readonly sendEnabled = toSignal(
    this.sendPolicyService.disableSend$.pipe(map((disableSend) => !disableSend)),
    { initialValue: true },
  );

  protected readonly isMacOs = this.platformUtilsService.getDevice() === DeviceType.MacOsDesktop;

  protected openGenerator() {
    this.dialogService.open(CredentialGeneratorComponent);
  }

  protected openExport() {
    this.dialogService.open(ExportDesktopComponent);
  }
}
