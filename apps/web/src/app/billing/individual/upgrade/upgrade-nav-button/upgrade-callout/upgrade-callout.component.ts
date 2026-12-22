import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { of, switchMap } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ButtonComponent, CalloutComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { UpgradeFlowService } from "../../services/upgrade-flow.service";

@Component({
  selector: "app-upgrade-callout",
  imports: [CalloutComponent, ButtonComponent, I18nPipe],
  templateUrl: "./upgrade-callout.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UpgradeCalloutComponent {
  private readonly accountService = inject(AccountService);
  private readonly premiumTrialEndPromptService = inject(PremiumTrialEndPromptService);
  private readonly upgradeFlowService = inject(UpgradeFlowService);

  protected readonly dismissed = toSignal(this.upgradeFlowService.calloutDismissed$, {
    initialValue: true,
  });

  protected readonly trialEndPending = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.premiumTrialEndPromptService.trialEndPending$(account.id) : of(false),
      ),
    ),
    { initialValue: true },
  );

  protected readonly upgrade = () => this.upgradeFlowService.upgrade();

  protected readonly dismiss = () => this.upgradeFlowService.dismissCallout();
}
