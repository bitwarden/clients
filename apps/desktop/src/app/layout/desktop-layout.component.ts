import { Component, inject } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { Router, RouterModule } from "@angular/router";
import { map } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { PasswordManagerLogo } from "@bitwarden/assets/svg";
import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogService, LayoutComponent, NavigationModule } from "@bitwarden/components";
import { SendPolicyService } from "@bitwarden/send-ui";
import { I18nPipe } from "@bitwarden/ui-common";
import { VaultManageNavComponent, VaultNavSectionComponent } from "@bitwarden/vault";

import { VaultFilterComponent } from "../../vault/app/vault-v3/vault-filter/vault-filter.component";
import { ExportDesktopComponent } from "../tools/export/export-desktop.component";
import { CredentialGeneratorComponent } from "../tools/generator/credential-generator.component";
import { ImportDesktopComponent } from "../tools/import/import-desktop.component";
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
    VaultFilterComponent,
    SendFiltersNavComponent,
    VaultNavSectionComponent,
    VaultManageNavComponent,
  ],
  templateUrl: "./desktop-layout.component.html",
})
export class DesktopLayoutComponent {
  private dialogService = inject(DialogService);
  private sendPolicyService = inject(SendPolicyService);
  private configService = inject(ConfigService);
  private platformUtilsService = inject(PlatformUtilsService);
  private router = inject(Router);

  protected readonly logo = PasswordManagerLogo;

  /**
   * Tells the user once when their reverse Premium trial has ended. Subscribed here because this
   * screen is only shown to a signed-in user with an unlocked vault.
   */
  private readonly premiumTrialEndPrompt = inject(PremiumTrialEndPromptService)
    .promptWhenTrialEnds$.pipe(takeUntilDestroyed())
    .subscribe();

  protected readonly sendEnabled = toSignal(
    this.sendPolicyService.disableSend$.pipe(map((disableSend) => !disableSend)),
    { initialValue: true },
  );

  protected readonly vfo1Foundation = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.VFO1Foundation),
    { initialValue: false },
  );

  // TODO: remove once pm-35053-import-upgrade is retired
  protected readonly importUpgradeEnabled = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.ImportUpgrade),
    { initialValue: false },
  );

  protected readonly isMacOs = this.platformUtilsService.getDevice() === DeviceType.MacOsDesktop;

  protected openGenerator() {
    this.dialogService.open(CredentialGeneratorComponent);
  }

  protected async openImport() {
    if (await this.configService.getFeatureFlag(FeatureFlag.ImportUpgrade)) {
      await this.router.navigate(["/import"]);
      return;
    }
    this.dialogService.open(ImportDesktopComponent);
  }

  protected openExport() {
    this.dialogService.open(ExportDesktopComponent);
  }
}
