import { OverlayModule, OVERLAY_DEFAULT_CONFIG } from "@angular/cdk/overlay";
import { NgModule } from "@angular/core";
import { ReactiveFormsModule } from "@angular/forms";
import { BrowserAnimationsModule } from "@angular/platform-browser/animations";

import { PremiumTrialHubFeatures } from "@bitwarden/angular/billing/components/premium-trial";
import { ExternalCheckoutPremiumUpgradeNudgeService } from "@bitwarden/angular/billing/services/external-checkout-premium-upgrade-nudge.service";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { IconModule, SpinnerComponent } from "@bitwarden/components";

import { SshAgentService } from "../autofill/services/ssh-agent.service";
import { DesktopPremiumTrialHubFeatures } from "../billing/services/desktop-premium-trial-hub-features";
import { DesktopPremiumUpgradePromptService } from "../billing/services/desktop-premium-upgrade-prompt.service";

import { AvatarComponent } from "./components/avatar.component";
import { ServicesModule } from "./services/services.module";

@NgModule({
  imports: [
    BrowserAnimationsModule,
    JslibModule,
    IconModule,
    SpinnerComponent,
    ReactiveFormsModule,
    OverlayModule,
    ServicesModule,
  ],
  declarations: [AvatarComponent],
  exports: [
    BrowserAnimationsModule,
    JslibModule,
    IconModule,
    SpinnerComponent,
    ReactiveFormsModule,
    OverlayModule,
    AvatarComponent,
  ],
  providers: [
    SshAgentService,
    {
      provide: PremiumUpgradePromptService,
      useClass: DesktopPremiumUpgradePromptService,
    },
    // The trial-ended dialog opens outside any page, so the features it lists are provided app-wide.
    {
      provide: PremiumTrialHubFeatures,
      useClass: DesktopPremiumTrialHubFeatures,
    },
    {
      provide: PremiumUpgradeNudgeService,
      useClass: ExternalCheckoutPremiumUpgradeNudgeService,
    },
    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
  ],
})
export class OssModule {}
